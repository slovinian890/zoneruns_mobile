-- Animated frames around the profile photo, and the certified badge.
--
-- 1. avatar_frames is the catalog, user_frames says who bought what. Every
--    frame needs Premium: those that cost nothing come with it, the others are
--    bought with coins and only by Premium members.
-- 2. A bought frame stays bought. When Premium ends it stops showing, and it's
--    back when Premium is.
-- 3. The certified badge is Premium itself, so there's nothing to store for it.

create table public.avatar_frames (
  slug text primary key,
  name text not null,
  coin_cost integer not null default 0 check (coin_cost >= 0),
  sort_order integer not null
);

-- The pictures are in the app: assets/images/avatar-frames, by slug.
insert into public.avatar_frames (slug, name, coin_cost, sort_order) values
  ('aurora',    'Aurora',    0,   1),
  ('conquest',  'Conquest',  0,   2),
  ('victory',   'Victory',   0,   3),
  ('heartbeat', 'Heartbeat', 0,   4),
  ('wildfire',  'Wildfire',  150, 5),
  ('frost',     'Frost',     150, 6),
  ('thunder',   'Thunder',   250, 7),
  ('royal',     'Royal',     300, 8);

create table public.user_frames (
  user_id uuid not null references public.profiles(id) on delete cascade,
  frame_slug text not null references public.avatar_frames(slug) on delete cascade,
  bought_at timestamptz not null default now(),
  primary key (user_id, frame_slug)
);
create index idx_user_frames_frame on public.user_frames (frame_slug);

alter table public.avatar_frames enable row level security;
alter table public.user_frames enable row level security;
revoke all on public.avatar_frames, public.user_frames from public, anon, authenticated;
grant select on public.avatar_frames, public.user_frames to authenticated;
grant all on public.avatar_frames, public.user_frames to service_role;

create policy "Signed-in users see the frames" on public.avatar_frames
  for select to authenticated using (true);
create policy "Users see their own frames" on public.user_frames
  for select to authenticated using ((select auth.uid()) = user_id);

alter table public.profiles add column avatar_frame text
  references public.avatar_frames(slug) on update cascade on delete set null;

-- As in 042: a direct write to profiles can't change how a profile looks.
create or replace function public.protect_profile_looks()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.banner_theme := 'plain';
      new.title_slug := null;
      new.showcase := '[]'::jsonb;
      new.avatar_frame := null;
    else
      new.banner_theme := old.banner_theme;
      new.title_slug := old.title_slug;
      new.showcase := old.showcase;
      new.avatar_frame := old.avatar_frame;
    end if;
  end if;
  return new;
end;
$$;

alter table public.coin_transactions drop constraint coin_transactions_kind_check;
alter table public.coin_transactions add constraint coin_transactions_kind_check check (kind in (
  'run', 'login', 'fortify', 'bounty_place', 'bounty_payout', 'bounty_refund',
  'purchase', 'purchase_refund', 'banner', 'frame'));

create function public.buy_frame(p_frame text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user_id uuid := auth.uid();
  v_is_premium boolean;
  v_cost integer;
  v_coins integer;
begin
  select is_premium into v_is_premium from public.profiles where id = v_user_id;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'not_signed_in');
  end if;

  select coin_cost into v_cost from public.avatar_frames where slug = p_frame;
  if not found or v_cost = 0 then
    return jsonb_build_object('success', false, 'reason', 'not_for_sale');
  end if;
  if not v_is_premium then
    return jsonb_build_object('success', false, 'reason', 'premium_only');
  end if;

  -- The insert comes first: a second tap waits here and is never charged.
  insert into public.user_frames (user_id, frame_slug) values (v_user_id, p_frame)
  on conflict do nothing;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'already_owned');
  end if;

  update public.user_stats set coins = coins - v_cost
  where user_id = v_user_id and coins >= v_cost
  returning coins into v_coins;
  if not found then
    delete from public.user_frames where user_id = v_user_id and frame_slug = p_frame;
    return jsonb_build_object('success', false, 'reason', 'not_enough_coins', 'cost', v_cost,
      'coins', (select coins from public.user_stats where user_id = v_user_id));
  end if;

  insert into public.coin_transactions (user_id, amount, distance_km, kind)
  values (v_user_id, -v_cost, 0, 'frame');

  return jsonb_build_object('success', true, 'coins', v_coins);
end;
$$;

-- As in 042, plus the frame. Null still means "leave it as it is"; the frame
-- 'none' takes it off.
drop function public.save_profile_look(text, text, text, uuid);
create function public.save_profile_look(
  p_trail_color text default null,
  p_hex_skin text default null,
  p_banner text default null,
  p_hero_id uuid default null,
  p_frame text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user_id uuid := auth.uid();
  v_is_premium boolean;
  v_banner public.banner_themes%rowtype;
  v_frame public.avatar_frames%rowtype;
begin
  select is_premium into v_is_premium from public.profiles where id = v_user_id;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'not_signed_in');
  end if;

  if p_trail_color is not null and p_trail_color !~ '^#[0-9A-Fa-f]{6}$' then
    return jsonb_build_object('success', false, 'reason', 'bad_color');
  end if;

  if p_hex_skin is not null then
    if p_hex_skin not in ('solid', 'rainbow', 'gold', 'sparkle') then
      return jsonb_build_object('success', false, 'reason', 'not_found');
    end if;
    if p_hex_skin <> 'solid' and not v_is_premium then
      return jsonb_build_object('success', false, 'reason', 'premium_only');
    end if;
  end if;

  if p_banner is not null then
    select * into v_banner from public.banner_themes where slug = p_banner;
    if not found then
      return jsonb_build_object('success', false, 'reason', 'not_found');
    end if;
    if v_banner.premium_only and not v_is_premium then
      return jsonb_build_object('success', false, 'reason', 'premium_only');
    end if;
    if v_banner.coin_cost > 0 and not exists (
      select 1 from public.user_banners where user_id = v_user_id and theme_slug = p_banner
    ) then
      return jsonb_build_object('success', false, 'reason', 'not_owned');
    end if;
  end if;

  if p_frame is not null and p_frame <> 'none' then
    select * into v_frame from public.avatar_frames where slug = p_frame;
    if not found then
      return jsonb_build_object('success', false, 'reason', 'not_found');
    end if;
    if not v_is_premium then
      return jsonb_build_object('success', false, 'reason', 'premium_only');
    end if;
    if v_frame.coin_cost > 0 and not exists (
      select 1 from public.user_frames where user_id = v_user_id and frame_slug = p_frame
    ) then
      return jsonb_build_object('success', false, 'reason', 'not_owned');
    end if;
  end if;

  if p_hero_id is not null and not exists (
    select 1 from public.user_heroes where user_id = v_user_id and hero_id = p_hero_id
  ) then
    return jsonb_build_object('success', false, 'reason', 'not_owned');
  end if;

  update public.profiles set
    trail_color = coalesce(p_trail_color, trail_color),
    premium_hex_skin = coalesce(p_hex_skin, premium_hex_skin),
    banner_theme = coalesce(p_banner, banner_theme),
    avatar_frame = case when p_frame is null then avatar_frame else nullif(p_frame, 'none') end,
    active_hero_id = coalesce(p_hero_id, active_hero_id)
  where id = v_user_id;

  return jsonb_build_object('success', true);
end;
$$;

-- The profile card also says which frame to show. Everything else in it stays
-- exactly as it is live, so this only adds a line after 'is_premium'.
do $$
declare
  v_old text := pg_get_functiondef('public.get_profile_card(uuid, date)'::regprocedure);
  v_new text := replace(v_old, '''is_premium'', p.is_premium,',
    '''is_premium'', p.is_premium,' || E'\n    ''frame'', case when p.is_premium then p.avatar_frame end,');
begin
  if v_new = v_old then
    raise exception 'get_profile_card has changed, so the frame couldn''t be added to it.';
  end if;
  execute v_new;
end;
$$;

-- Who is certified and which frame they wear, for people in lists: the feed,
-- leaderboards, chats.
create function public.get_runner_looks(p_ids uuid[])
returns table (id uuid, certified boolean, frame text)
language sql
stable
set search_path to 'public'
as $$
  select p.id, p.is_premium, case when p.is_premium then p.avatar_frame end
  from public.profiles p
  where p.id = any(p_ids[1:200]);
$$;

revoke execute on function
  public.buy_frame(text),
  public.save_profile_look(text, text, text, uuid, text),
  public.get_runner_looks(uuid[])
  from public, anon;
grant execute on function
  public.buy_frame(text),
  public.save_profile_look(text, text, text, uuid, text),
  public.get_runner_looks(uuid[])
  to authenticated, service_role;
