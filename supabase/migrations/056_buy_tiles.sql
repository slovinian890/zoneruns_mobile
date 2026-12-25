-- With Premium, free tiles can be bought with coins.
--
-- What a tile costs, in coins:
--  * 20 to start with,
--  * 10 more for every fight on it or on the 6 tiles around it in the last 7
--    days (the hot zones), but never more than 100 for that tile,
--  * 5 more for every tile bought earlier that day, also within one purchase.
--
-- So that land still starts with a run:
--  * It has to touch land of your side, or another tile of the same purchase that does.
--  * At most 10 a day.
--  * A free tile that was fought over in the last 24 hours can't be bought yet:
--    whoever freed it by running gets the first chance.
--
-- A bought tile is as strong as one just taken by day (level 1 of 2), counts for
-- the group its buyer runs for, and fades like any other. It isn't a claim, so
-- it doesn't count in this week's leaderboard, only in the land someone holds.
--
-- Needs 053. Independent of 050, 051 and 055.

alter table public.coin_transactions drop constraint coin_transactions_kind_check;
alter table public.coin_transactions add constraint coin_transactions_kind_check check (kind = any (array[
  'run', 'login', 'fortify', 'bounty_place', 'bounty_payout', 'bounty_refund', 'purchase', 'purchase_refund', 'banner', 'frame',
  'tile']));

create table public.tile_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  hex_col integer not null,
  hex_row integer not null,
  price integer not null check (price > 0),
  created_at timestamptz not null default now()
);
create index idx_tile_purchases_user on public.tile_purchases using btree (user_id, created_at);
-- No policies: only the functions below use it.
alter table public.tile_purchases enable row level security;
revoke all on public.tile_purchases from public, anon, authenticated;

-- What these tiles cost this runner now, or why they can't have them. The only
-- place that knows the rules: the app shows what this says.
create function public.tile_offer(p_user_id uuid, p_hexes jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  c_start constant int := 20;
  c_per_fight constant int := 10;
  c_most constant int := 100;
  c_per_earlier constant int := 5;
  c_a_day constant int := 10;
  v_group_id uuid;
  v_wanted int;
  v_left int;
  v_reached int;
  v_offer jsonb;
begin
  select active_group_id into v_group_id
    from public.profiles
    where id = p_user_id and is_premium and (premium_expires_at is null or premium_expires_at > now());
  if not found then
    return jsonb_build_object('success', false, 'reason', 'needs_premium');
  end if;

  select c_a_day - count(*) into v_left
    from public.tile_purchases where user_id = p_user_id and created_at >= current_date;

  v_wanted := case when jsonb_typeof(p_hexes) = 'array' then jsonb_array_length(p_hexes) else 0 end;
  if v_left <= 0 or v_wanted > v_left then
    return jsonb_build_object('success', false, 'reason', 'daily_limit', 'left_today', greatest(v_left, 0));
  end if;
  if v_wanted < 1 or v_wanted <> (
    select count(distinct ((hex->>'col')::int, (hex->>'row')::int))
    from jsonb_array_elements(p_hexes) hex
    where hex->>'col' is not null and hex->>'row' is not null
  ) then
    return jsonb_build_object('success', false, 'reason', 'invalid_tiles');
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_hexes) hex
    join public.hex_claims hc on hc.hex_col = (hex->>'col')::int and hc.hex_row = (hex->>'row')::int
  ) then
    return jsonb_build_object('success', false, 'reason', 'taken');
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_hexes) hex
    join public.hex_flip_events fe on fe.hex_col = (hex->>'col')::int and fe.hex_row = (hex->>'row')::int
    where fe.flipped_at > now() - interval '24 hours'
  ) then
    return jsonb_build_object('success', false, 'reason', 'just_fought');
  end if;

  -- From the runner's side's land outwards, one tile at a time.
  with recursive wanted as (
    select (hex->>'col')::int as c, (hex->>'row')::int as r from jsonb_array_elements(p_hexes) hex
  ),
  around(dc, dr) as (values (1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1), (1, -1)),
  reached as (
    select w.c, w.r
    from wanted w
    where exists (
      select 1 from around a
      join public.hex_claims hc on hc.hex_col = w.c + a.dc and hc.hex_row = w.r + a.dr
      where public.is_hex_ally(hc.user_id, hc.owner_group_id, p_user_id, v_group_id)
    )
    union
    select w.c, w.r
    from reached
    cross join around a
    join wanted w on w.c = reached.c + a.dc and w.r = reached.r + a.dr
  )
  select count(*) into v_reached from reached;
  if v_reached < v_wanted then
    return jsonb_build_object('success', false, 'reason', 'too_far');
  end if;

  with priced as (
    select w.c, w.r, f.fights, least(c_start + c_per_fight * f.fights, c_most)::int as price
    from (select (hex->>'col')::int as c, (hex->>'row')::int as r from jsonb_array_elements(p_hexes) hex) w
    cross join lateral (
      select count(*)::int as fights
      from (values (0, 0), (1, 0), (0, 1), (-1, 1), (-1, 0), (0, -1), (1, -1)) as near(dc, dr)
      join public.hex_flip_events fe on fe.hex_col = w.c + near.dc and fe.hex_row = w.r + near.dr
      where fe.flipped_at > now() - interval '7 days'
    ) f
  )
  select jsonb_build_object(
      'success', true,
      'tiles', jsonb_agg(jsonb_build_object('col', c, 'row', r, 'price', price, 'fights', fights) order by c, r),
      'start', c_start * v_wanted,
      'heat', sum(price) - c_start * v_wanted,
      -- 5 for every tile before it today, one more for each in this purchase.
      'extra', c_per_earlier * (v_wanted * (c_a_day - v_left) + v_wanted * (v_wanted - 1) / 2),
      'left_today', v_left)
    into v_offer
    from priced;

  return v_offer || jsonb_build_object(
    'total', (v_offer->>'start')::int + (v_offer->>'heat')::int + (v_offer->>'extra')::int);
end;
$$;

-- For the sheet on the Map tab, before buying.
create function public.get_tile_offer(p_hexes jsonb)
returns jsonb
language sql
stable
security definer
set search_path to 'public'
as $$
  select public.tile_offer(auth.uid(), p_hexes);
$$;

-- p_total is what the app showed. If the price went up since, nothing is bought.
create function public.buy_tiles(p_hexes jsonb, p_total integer)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_user_id uuid := auth.uid();
  v_offer jsonb;
  v_total int;
  v_wanted int;
  v_new int;
  v_coins int;
  v_geom extensions.geometry;
begin
  -- One purchase at a time for each runner, or two at once could pass the daily limit.
  select coins into v_coins from public.user_stats where user_id = v_user_id for update;

  v_offer := public.tile_offer(v_user_id, p_hexes);
  if not (v_offer->>'success')::boolean then
    return v_offer;
  end if;

  v_total := (v_offer->>'total')::int;
  if p_total is null or v_total > p_total then
    return jsonb_build_object('success', false, 'reason', 'price_changed', 'total', v_total);
  end if;
  if coalesce(v_coins, 0) < v_total then
    return jsonb_build_object('success', false, 'reason', 'insufficient_coins', 'total', v_total, 'coins', coalesce(v_coins, 0));
  end if;

  v_wanted := jsonb_array_length(v_offer->'tiles');
  begin
    insert into public.hex_claims (hex_col, hex_row, user_id, run_id, level, max_level, owner_group_id, claimed_at)
    select (tile->>'col')::int, (tile->>'row')::int, v_user_id, null, 1, 2,
      (select active_group_id from public.profiles where id = v_user_id), now()
    from jsonb_array_elements(v_offer->'tiles') tile
    on conflict (hex_col, hex_row) do nothing;
    get diagnostics v_new = row_count;
    -- A run took one of them this very moment. Undoes the others.
    if v_new < v_wanted then
      raise exception using errcode = 'ZR001';
    end if;
  exception when sqlstate 'ZR001' then
    return jsonb_build_object('success', false, 'reason', 'taken');
  end;

  update public.user_stats set coins = coins - v_total where user_id = v_user_id;
  insert into public.coin_transactions (user_id, run_id, amount, distance_km, kind)
    values (v_user_id, null, -v_total, 0, 'tile');
  insert into public.tile_purchases (user_id, hex_col, hex_row, price)
    select v_user_id, (tile->>'col')::int, (tile->>'row')::int, (tile->>'price')::int
    from jsonb_array_elements(v_offer->'tiles') tile;

  -- Their total land got bigger.
  select extensions.ST_Multi(extensions.ST_Union(public.hex_polygon(hex_col, hex_row))) into v_geom
    from public.hex_claims where user_id = v_user_id;
  insert into public.user_territory (user_id, geom, area_m2, color, updated_at)
    values (v_user_id, v_geom, extensions.ST_Area(v_geom::extensions.geography),
      coalesce((select trail_color from public.profiles where id = v_user_id), '#5B7EA4'), now())
    on conflict (user_id) do update
      set geom = excluded.geom, area_m2 = excluded.area_m2, updated_at = now();

  return jsonb_build_object('success', true, 'bought', v_wanted, 'total', v_total,
    'left_today', (v_offer->>'left_today')::int - v_wanted);
end;
$$;

-- New functions are open to everyone by default.
revoke execute on function
  public.tile_offer(uuid, jsonb),
  public.get_tile_offer(jsonb),
  public.buy_tiles(jsonb, integer)
from public, anon, authenticated, service_role;
grant execute on function public.get_tile_offer(jsonb), public.buy_tiles(jsonb, integer) to authenticated;
