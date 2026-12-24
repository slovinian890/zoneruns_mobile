-- The app counts in tiles instead of m² and km².
--
-- Only adds two new functions. The old leaderboard functions stay as they are:
-- the website and older versions of the app still use them. The app works
-- without this file too: it then estimates tiles from the area, and Social
-- doesn't say what people did lately.
--
-- 1. get_tile_board(): the four leaderboards, counted and ranked in tiles.
-- 2. get_runner_activity(): what the people you follow did lately.

create or replace function public.get_tile_board(
  p_groups boolean default false, p_week boolean default false, p_limit integer default 50)
returns table(id uuid, name text, username text, avatar_url text, color text, member_count integer,
  tiles integer, rank bigint)
language sql stable security definer
set search_path to 'public', 'extensions'
as $$
  with runner_tiles as (
    -- All the land someone holds now.
    select hc.user_id, count(*) as tiles
    from public.hex_claims hc
    where not p_week
    group by hc.user_id
    union all
    -- Won minus lost in the last 7 days.
    select moved.user_id, sum(moved.tiles)
    from (
      select tc.user_id, public.claimed_tile_count(tc.area_m2, tc.geom) as tiles
      from public.territory_claims tc
      where p_week and tc.created_at >= now() - interval '7 days'
      union all
      select an.victim_id, -coalesce(an.zones_lost, 0)
      from public.attack_notifications an
      where p_week and an.created_at >= now() - interval '7 days'
    ) moved
    group by moved.user_id
  ),
  board as (
    select p.id, coalesce(nullif(p.display_name, ''), p.username) as name, p.username, p.avatar_url,
      p.trail_color as color, null::integer as member_count, rt.tiles::int as tiles
    from runner_tiles rt
    join public.profiles p on p.id = rt.user_id
    where not p_groups
    union all
    -- Private groups stay off the board.
    select g.id, g.name, null, null, g.color, g.member_count, sum(rt.tiles)::int
    from public.groups g
    join public.group_members gm on gm.group_id = g.id
    join runner_tiles rt on rt.user_id = gm.user_id
    where p_groups and g.is_public
    group by g.id
  )
  select b.id, b.name, b.username, b.avatar_url, b.color, b.member_count, b.tiles, rank() over (order by b.tiles desc)
  from board b
  where (select auth.uid()) is not null
  order by b.tiles desc, b.name
  limit least(greatest(p_limit, 1), 100);
$$;

-- Runs are private, so this only answers for people on one of your two lists,
-- never for anyone blocked, and only says the day and the length. Ghost runs
-- stay secret.
create or replace function public.get_runner_activity(p_user_ids uuid[])
returns table(user_id uuid, ran_on date, ran_km numeric, took_on date, took_tiles integer, group_name text)
language sql stable security definer
set search_path to 'public', 'extensions'
as $$
  select p.id, run.run_date, run.distance_km, claim.taken_on, claim.tiles, g.name
  from public.profiles p
  left join lateral (
    select r.run_date, r.distance_km
    from public.runs r
    where r.user_id = p.id and r.duplicate_of is null and not coalesce(r.is_ghost, false) and r.distance_km > 0
    order by r.run_date desc, r.created_at desc
    limit 1
  ) run on true
  left join lateral (
    select coalesce(r.run_date, c.created_at::date) as taken_on, public.claimed_tile_count(c.area_m2, c.geom) as tiles
    from public.territory_claims c
    left join public.runs r on r.id = c.run_id
    where c.user_id = p.id and c.area_m2 > 0 and not coalesce(r.is_ghost, false)
    order by c.created_at desc
    limit 1
  ) claim on true
  -- A private group's name is only for its members.
  left join public.groups g on g.id = p.active_group_id and (g.is_public or exists (
    select 1 from public.group_members gm where gm.group_id = g.id and gm.user_id = (select auth.uid())))
  where p.id = any(p_user_ids[1:200])
    and exists (
      select 1 from public.followers f
      where (f.follower_id = (select auth.uid()) and f.following_id = p.id)
         or (f.follower_id = p.id and f.following_id = (select auth.uid())))
    and not public.is_blocked_with(p.id);
$$;

-- New functions are open to everyone by default. Only signed-in people may use these.
revoke execute on function public.get_tile_board(boolean, boolean, integer), public.get_runner_activity(uuid[]) from public, anon;
grant execute on function public.get_tile_board(boolean, boolean, integer), public.get_runner_activity(uuid[]) to authenticated, service_role;
