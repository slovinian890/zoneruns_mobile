-- In-app purchases (Apple App Store, StoreKit 2).
--
-- The app never credits anything itself. After a purchase it sends Apple's
-- signed transaction to the `verify-purchase` Edge Function, which asks
-- Apple's App Store Server API whether the transaction is real and then
-- calls grant_iap_purchase() below with the service-role key. Renewals,
-- expiries and refunds arrive later through the `app-store-notifications`
-- Edge Function, which calls the same function.
--
-- What can be bought (see iap_products below, and constants/store-products.ts
-- in the app, which must list the same product IDs):
--   * coin packs        consumable       credited to user_stats.coins
--   * heroes            non-consumable   a row in user_heroes (the same
--                                        heroes can still be unlocked with
--                                        coins through unlock_hero())
--   * ZoneRuns Premium  auto-renewing    profiles.is_premium (+ expiry)

-- ── catalog: maps an App Store product ID to what it grants ──────────────
create table if not exists public.iap_products (
  product_id text primary key,
  kind text not null check (kind in ('coins', 'hero', 'premium')),
  coins int check (coins is null or coins > 0),
  hero_slug text references public.heroes(slug),
  check (
    (kind = 'coins' and coins is not null and hero_slug is null) or
    (kind = 'hero' and hero_slug is not null and coins is null) or
    (kind = 'premium' and coins is null and hero_slug is null)
  )
);

alter table public.iap_products enable row level security;

drop policy if exists "IAP catalog is viewable by everyone" on public.iap_products;
create policy "IAP catalog is viewable by everyone"
on public.iap_products for select
using (true);

insert into public.iap_products (product_id, kind, coins, hero_slug) values
  ('com.filip90.runner.coins.100',            'coins',   100,  null),
  ('com.filip90.runner.coins.550',            'coins',   550,  null),
  ('com.filip90.runner.coins.1200',           'coins',   1200, null),
  ('com.filip90.runner.hero.fire_dragon',     'hero',    null, 'fire-dragon'),
  ('com.filip90.runner.hero.kitsune',         'hero',    null, 'kitsune'),
  ('com.filip90.runner.hero.shadow_sovereign','hero',    null, 'shadow-sovereign'),
  ('com.filip90.runner.hero.lich_king',       'hero',    null, 'lich-king'),
  ('com.filip90.runner.premium.monthly',      'premium', null, null),
  ('com.filip90.runner.premium.yearly',       'premium', null, null)
on conflict (product_id) do update
  set kind = excluded.kind, coins = excluded.coins, hero_slug = excluded.hero_slug;

-- ── ledger: one row per Apple transaction, so nothing is credited twice ──
create table if not exists public.iap_transactions (
  transaction_id text primary key,
  original_transaction_id text not null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  product_id text not null references public.iap_products(product_id),
  environment text not null,          -- 'Production', 'Sandbox' or 'Xcode'
  purchased_at timestamptz,
  expires_at timestamptz,             -- subscriptions only
  revoked_at timestamptz,             -- set when Apple refunds/revokes it
  created_at timestamptz not null default now()
);

create index if not exists idx_iap_transactions_user on public.iap_transactions(user_id, created_at desc);
create index if not exists idx_iap_transactions_original on public.iap_transactions(original_transaction_id);

alter table public.iap_transactions enable row level security;

drop policy if exists "Users can view their own purchases" on public.iap_transactions;
create policy "Users can view their own purchases"
on public.iap_transactions for select
using (auth.uid() = user_id);
-- No insert/update policies: only the service-role functions below write.

-- ── coin history labels for bought / refunded coins ──────────────────────
alter table public.coin_transactions drop constraint if exists coin_transactions_kind_check;
alter table public.coin_transactions add constraint coin_transactions_kind_check
  check (kind in ('run', 'login', 'fortify', 'bounty_place', 'bounty_payout', 'bounty_refund',
                  'purchase', 'purchase_refund'));

-- ── profiles: when the current premium period ends ───────────────────────
alter table public.profiles add column if not exists premium_expires_at timestamptz;

-- Same protection as is_premium (023_premium_subscription.sql): the app's own
-- "update my profile" path must not be able to extend its own premium.
create or replace function public.protect_premium_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(current_setting('role', true), '');
begin
  if v_role in ('authenticated', 'anon') then
    if new.is_premium is distinct from old.is_premium then
      new.is_premium := old.is_premium;
    end if;
    if new.premium_expires_at is distinct from old.premium_expires_at then
      new.premium_expires_at := old.premium_expires_at;
    end if;
  end if;

  if not new.is_premium then
    new.premium_hex_skin := 'solid';
  end if;

  return new;
end;
$$;

revoke execute on function public.protect_premium_columns() from public, anon, authenticated, service_role;

-- ── recompute premium from the ledger ────────────────────────────────────
-- Premium is on while any non-revoked premium transaction of this user has
-- not expired yet. A manual grant (is_premium set in the SQL editor with no
-- premium_expires_at) is left alone, so testing the old way still works.
create or replace function public.refresh_premium_status(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expires timestamptz;
  v_manual boolean;
begin
  select max(t.expires_at) into v_expires
  from public.iap_transactions t
  join public.iap_products p on p.product_id = t.product_id
  where t.user_id = p_user_id and p.kind = 'premium' and t.revoked_at is null;

  select (is_premium and premium_expires_at is null) into v_manual
  from public.profiles where id = p_user_id;

  if v_expires is null and coalesce(v_manual, false) then
    return true;
  end if;

  update public.profiles
  set is_premium = coalesce(v_expires > now(), false),
      premium_expires_at = v_expires
  where id = p_user_id;

  return coalesce(v_expires > now(), false);
end;
$$;

revoke execute on function public.refresh_premium_status(uuid) from public, anon, authenticated;
grant execute on function public.refresh_premium_status(uuid) to service_role;

-- ── grant_iap_purchase: called only by the verify-purchase Edge Function ─
-- The Edge Function has already confirmed the transaction with Apple. This
-- function is idempotent: the same transaction can be sent any number of
-- times (app restarts, restores, retries) and is credited exactly once.
--
-- Returns jsonb { status: 'entitled', already_granted: bool }
--            or { status: 'ownership_conflict' }   (another account owns it)
--            or { status: 'invalid', reason: text }
create or replace function public.grant_iap_purchase(
  p_user_id uuid,
  p_transaction_id text,
  p_original_transaction_id text,
  p_product_id text,
  p_environment text,
  p_purchased_at timestamptz,
  p_expires_at timestamptz default null,
  p_revoked_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product public.iap_products;
  v_existing_user uuid;
  v_owner_of_original uuid;
  v_hero_id uuid;
  v_inserted int;
begin
  select * into v_product from public.iap_products where product_id = p_product_id;
  if v_product.product_id is null then
    return jsonb_build_object('status', 'invalid', 'reason', 'unknown_product');
  end if;

  -- A non-consumable or subscription belongs to the account that first
  -- claimed it (its whole chain of renewals shares original_transaction_id).
  if v_product.kind <> 'coins' then
    select user_id into v_owner_of_original
    from public.iap_transactions
    where original_transaction_id = p_original_transaction_id
    order by created_at
    limit 1;

    if v_owner_of_original is not null and v_owner_of_original <> p_user_id then
      return jsonb_build_object('status', 'ownership_conflict');
    end if;
  end if;

  insert into public.iap_transactions (
    transaction_id, original_transaction_id, user_id, product_id, environment,
    purchased_at, expires_at, revoked_at
  ) values (
    p_transaction_id, p_original_transaction_id, p_user_id, p_product_id, p_environment,
    p_purchased_at, p_expires_at, p_revoked_at
  )
  on conflict (transaction_id) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
    select user_id into v_existing_user from public.iap_transactions where transaction_id = p_transaction_id;
    if v_existing_user <> p_user_id then
      return jsonb_build_object('status', 'ownership_conflict');
    end if;

    -- Already recorded: keep expiry/revocation current, re-apply the hero
    -- (harmless if owned) and recompute premium, but never re-credit coins.
    update public.iap_transactions
    set expires_at = coalesce(p_expires_at, expires_at),
        revoked_at = coalesce(p_revoked_at, revoked_at)
    where transaction_id = p_transaction_id;
  end if;

  if p_revoked_at is not null then
    if v_product.kind = 'premium' then
      perform public.refresh_premium_status(p_user_id);
    end if;
    return jsonb_build_object('status', 'invalid', 'reason', 'revoked');
  end if;

  if v_product.kind = 'coins' and v_inserted = 1 then
    update public.user_stats set coins = coins + v_product.coins where user_id = p_user_id;
    if not found then
      insert into public.user_stats (user_id, coins) values (p_user_id, v_product.coins);
    end if;

    insert into public.coin_transactions (user_id, run_id, amount, distance_km, kind)
    values (p_user_id, null, v_product.coins, 0, 'purchase');

  elsif v_product.kind = 'hero' then
    select id into v_hero_id from public.heroes where slug = v_product.hero_slug;
    insert into public.user_heroes (user_id, hero_id, tier)
    values (p_user_id, v_hero_id, 1)
    on conflict (user_id, hero_id) do nothing;

  elsif v_product.kind = 'premium' then
    perform public.refresh_premium_status(p_user_id);
  end if;

  return jsonb_build_object('status', 'entitled', 'already_granted', v_inserted = 0);
end;
$$;

revoke execute on function public.grant_iap_purchase(uuid, text, text, text, text, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.grant_iap_purchase(uuid, text, text, text, text, timestamptz, timestamptz, timestamptz) to service_role;

-- ── apply_iap_notification: renewals, expiries and refunds from Apple ────
-- Called by the app-store-notifications Edge Function after it has fetched
-- the transaction from Apple itself. Finds the account through the
-- subscription's / purchase's original transaction.
create or replace function public.apply_iap_notification(
  p_transaction_id text,
  p_original_transaction_id text,
  p_product_id text,
  p_environment text,
  p_purchased_at timestamptz,
  p_expires_at timestamptz,
  p_revoked_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_kind text;
  v_coins int;
  v_hero_slug text;
  v_was_revoked boolean;
begin
  select user_id into v_user_id
  from public.iap_transactions
  where original_transaction_id = p_original_transaction_id or transaction_id = p_transaction_id
  order by created_at
  limit 1;

  if v_user_id is null then
    -- Nobody has claimed this purchase in the app yet. It'll be credited when
    -- the app sends it through verify-purchase.
    return jsonb_build_object('status', 'unknown_user');
  end if;

  select kind, coins, hero_slug into v_kind, v_coins, v_hero_slug
  from public.iap_products where product_id = p_product_id;

  select revoked_at is not null into v_was_revoked
  from public.iap_transactions where transaction_id = p_transaction_id;

  if p_revoked_at is not null and v_kind = 'coins' and v_was_revoked is false then
    -- Refunded coin pack: take the coins back (never below zero).
    update public.user_stats set coins = greatest(0, coins - v_coins) where user_id = v_user_id;
    insert into public.coin_transactions (user_id, run_id, amount, distance_km, kind)
    values (v_user_id, null, -v_coins, 0, 'purchase_refund');
  end if;

  if p_revoked_at is not null and v_kind = 'hero' then
    delete from public.user_heroes uh
    using public.heroes h
    where uh.user_id = v_user_id and uh.hero_id = h.id and h.slug = v_hero_slug;
    update public.profiles set active_hero_id = null
    where id = v_user_id and active_hero_id = (select id from public.heroes where slug = v_hero_slug);
  end if;

  if v_kind = 'coins' and v_was_revoked is null then
    -- A coin purchase the app never reported isn't credited from here: the
    -- app's own verify-purchase call does that, exactly once.
    return jsonb_build_object('status', 'ignored');
  end if;

  insert into public.iap_transactions (
    transaction_id, original_transaction_id, user_id, product_id, environment,
    purchased_at, expires_at, revoked_at
  ) values (
    p_transaction_id, p_original_transaction_id, v_user_id, p_product_id, p_environment,
    p_purchased_at, p_expires_at, p_revoked_at
  )
  on conflict (transaction_id) do update
    set expires_at = coalesce(excluded.expires_at, iap_transactions.expires_at),
        revoked_at = coalesce(excluded.revoked_at, iap_transactions.revoked_at);

  if v_kind = 'hero' and p_revoked_at is null then
    insert into public.user_heroes (user_id, hero_id, tier)
    select v_user_id, id, 1 from public.heroes where slug = v_hero_slug
    on conflict (user_id, hero_id) do nothing;
  end if;

  if v_kind = 'premium' then
    perform public.refresh_premium_status(v_user_id);
  end if;

  return jsonb_build_object('status', 'applied');
end;
$$;

revoke execute on function public.apply_iap_notification(text, text, text, text, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.apply_iap_notification(text, text, text, text, timestamptz, timestamptz, timestamptz) to service_role;

-- ── switch off premium that ran out ──────────────────────────────────────
-- Apple's EXPIRED notification normally does this. This is the safety net
-- in case a notification never arrives: a daily pg_cron job, if pg_cron is
-- enabled (Supabase dashboard -> Database -> Extensions -> pg_cron).
create or replace function public.expire_lapsed_premium()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  update public.profiles
  set is_premium = false
  where is_premium and premium_expires_at is not null and premium_expires_at < now();
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.expire_lapsed_premium() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('expire-lapsed-premium', '15 * * * *', 'select public.expire_lapsed_premium()');
  end if;
exception when others then
  raise notice 'pg_cron schedule skipped: %', sqlerrm;
end;
$$;

-- The functions this migration replaces only read is_premium, so the
-- "expired but flag still true" window is at most an hour with pg_cron, or
-- until Apple's EXPIRED notification arrives without it.
