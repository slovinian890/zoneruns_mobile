-- Emails and routes are private.
--
-- Until now anyone holding the app's public key, even signed out, could read
-- every runner's email from profiles and every route from runs and
-- territory_claims.
--
-- 1. profiles.email was a copy of the sign-in email that nothing reads, so it's
--    gone. Blocking only that column would break "select *" in builds that are
--    already on people's phones.
-- 2. runs and territory_claims are readable only by the runner they belong to.
-- 3. What others may know about a run comes from functions that decide it
--    themselves. They run with their owner's rights (security definer), so
--    always check who is asking and leave out blocked people.
--
-- Builds from before this migration show other people's run posts without the
-- distance and time.

-- ------------------------------------------------------------------ emails --

do $$
begin
  if exists (
    select 1 from public.profiles p left join auth.users u on u.id = p.id
    where p.email is not null and lower(p.email) is distinct from lower(u.email)
  ) then
    raise exception 'An email in profiles differs from the sign-in email. Look at it before removing the column.';
  end if;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_username text := new.raw_user_meta_data->>'username';
  v_base text;
  v_suffix int := 1;
begin
  if v_username is null then
    v_base := coalesce(nullif(regexp_replace(lower(split_part(new.email, '@', 1)), '[^a-z0-9_]', '', 'g'), ''), 'runner');
    v_username := v_base;

    while exists (select 1 from public.profiles where username = v_username) loop
      v_suffix := v_suffix + 1;
      v_username := v_base || v_suffix::text;
    end loop;
  end if;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    v_username,
    coalesce(new.raw_user_meta_data->>'display_name', 'Janez')
  );

  insert into public.user_stats (user_id)
  values (new.id);

  insert into public.profile_settings (user_id)
  values (new.id);

  return new;
end;
$$;

alter table public.profiles drop column email;

-- ------------------------------------------------------------------ routes --

drop policy "Users can view all runs" on public.runs;
create policy "Users can view own runs" on public.runs
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy "Territory claims are viewable by everyone" on public.territory_claims;
create policy "Users can view own territory claims" on public.territory_claims
  for select to authenticated using ((select auth.uid()) = user_id);

-- These return totals, never a route. They already refuse signed-out callers,
-- and the profile ones refuse blocked pairs.
alter function public.runner_numbers(uuid, date) security definer;
alter function public.get_profile_card(uuid, date) security definer;
alter function public.get_rivalry(uuid, date) security definer;
-- With the caller's rights these could only see the caller's own lost tiles, so
-- everyone else's weekly number was too high.
alter function public.get_weekly_leaderboard(integer) security definer;
alter function public.get_weekly_group_leaderboard(integer) security definer;

-- Same card as in 040, plus the run's numbers, which the feed used to read from
-- runs. Only for your own runs and for runs their runner has posted.
drop function public.get_run_cards(uuid[]);
create function public.get_run_cards(p_run_ids uuid[])
returns table (
  run_id uuid,
  route jsonb,          -- [[lng, lat], ...] without the first and last 200 m of other people's runs; null when too short to hide them
  center jsonb,         -- [lng, lat] rounded to about 1 km, for runs with no route to show
  tiles jsonb,          -- [[col, row], ...]
  captured_count integer,
  weakened_count integer,
  cleared_count integer,
  rank_runs integer,    -- highest Runner Rank badge earned (100, 200, ...)
  group_name text,
  group_color text,
  distance_km numeric,
  duration interval,
  pace text,
  run_date date,
  run_time time,
  trail_color text
)
language sql
stable
security definer
set search_path to 'public', 'extensions'
as $$
  with run as (
    select r.id, r.user_id, r.distance_km, r.duration, r.pace, r.run_date, r.run_time,
      r.route_data->>'trailColor' as trail_color,
      l.line, coalesce(r.user_id = (select auth.uid()), false) as is_mine
    from public.runs r
    left join lateral (
      select extensions.ST_Transform(extensions.ST_MakeLine(array_agg(
        extensions.ST_SetSRID(extensions.ST_MakePoint(
          (pt->>'longitude')::double precision, (pt->>'latitude')::double precision), 4326)
        order by ord)), 3857) as line
      from jsonb_array_elements(
        case when jsonb_typeof(r.route_data->'coordinates') = 'array' then r.route_data->'coordinates' else '[]'::jsonb end
      ) with ordinality as t(pt, ord)
      where pt->>'longitude' is not null and pt->>'latitude' is not null
    ) l on true
    where r.id = any(p_run_ids[1:50])
      and (
        r.user_id = (select auth.uid())
        or (
          exists (select 1 from public.posts where posts.run_id = r.id and posts.user_id = r.user_id)
          and not public.is_blocked_with(r.user_id)
        )
      )
  ),
  measured as (
    select run.*,
      extensions.ST_Length(extensions.ST_Transform(run.line, 4326)::extensions.geography) as len_m,
      extensions.ST_Transform(extensions.ST_StartPoint(run.line), 4326) as start_pt,
      extensions.ST_Transform(extensions.ST_EndPoint(run.line), 4326) as end_pt
    from run
  ),
  trimmed as (
    select m.*,
      case
        when m.is_mine and extensions.ST_NPoints(m.line) >= 2 then m.line
        when m.len_m >= 500 then extensions.ST_LineSubstring(m.line, 200 / m.len_m, 1 - 200 / m.len_m)
      end as shown,
      -- Same idea as the claim's loop rule. Anything unclear counts as a path, which hides more.
      case when m.len_m >= 500
        and extensions.ST_Distance(m.start_pt::extensions.geography, m.end_pt::extensions.geography) <= 40
        and extensions.ST_NPoints(m.line) >= 4
      then extensions.ST_Area(extensions.ST_MakePolygon(
        extensions.ST_AddPoint(m.line, extensions.ST_StartPoint(m.line)))) >= 700
      else false end as is_loop
    from measured m
  )
  select
    t.id,
    extensions.ST_AsGeoJSON(extensions.ST_Transform(extensions.ST_Simplify(t.shown, 4, true), 4326), 5)::jsonb->'coordinates',
    case when t.start_pt is not null then jsonb_build_array(
      round(extensions.ST_X(t.start_pt)::numeric, 2), round(extensions.ST_Y(t.start_pt)::numeric, 2)) end,
    -- A path's tiles trace the route, so they stop where the shown route stops.
    case when t.shown is not null then (
      select jsonb_agg(cell)
      from jsonb_array_elements(coalesce(c.tiles, (
        select jsonb_agg(jsonb_build_array(hc.hex_col, hc.hex_row))
        from public.hex_claims hc where hc.run_id = t.id and hc.user_id = t.user_id
      ), '[]'::jsonb)) as cell
      where t.is_mine or t.is_loop or extensions.ST_Intersects(
        extensions.ST_Transform(public.hex_polygon((cell->>0)::int, (cell->>1)::int), 3857), t.shown)
    ) end,
    coalesce(round(c.area_m2 / hex.area_m2), 0)::int,
    coalesce(c.weakened_count, (
      select count(*) from public.hex_claims hc where hc.run_id = t.id and hc.user_id <> t.user_id
    ), 0)::int,
    coalesce((select sum((s->>'zones_lost')::int) from jsonb_array_elements(c.stolen_from) s), 0)::int,
    (select max(a.requirement_value)::int
      from public.user_achievements ua join public.achievements a on a.id = ua.achievement_id
      where ua.user_id = t.user_id and a.category = 'Runner Rank'),
    -- A private group's name is only for its members.
    case when g.is_public or exists (
      select 1 from public.group_members gm where gm.group_id = g.id and gm.user_id = (select auth.uid())
    ) then g.name end,
    g.color,
    t.distance_km, t.duration, t.pace, t.run_date, t.run_time, t.trail_color
  from trimmed t
  left join public.territory_claims c on c.run_id = t.id
  left join lateral (
    select extensions.ST_Area(public.hex_polygon(h.col, h.h_row)::extensions.geography) as area_m2
    from public.lonlat_to_hex(extensions.ST_X(t.start_pt), extensions.ST_Y(t.start_pt)) h
    where c.id is not null and t.start_pt is not null
  ) hex on true
  left join public.profiles p on p.id = t.user_id
  left join public.groups g on g.id = p.active_group_id;
$$;

-- People who ran lately and that the caller doesn't follow yet, for "Runners to
-- follow". Ghost runs are left out: "ran 2h ago" would give them away.
create or replace function public.get_runners_to_follow(p_limit integer default 10)
returns table (id uuid, username text, display_name text, avatar_url text, last_run_at timestamptz)
language sql
stable
security definer
set search_path to 'public'
as $$
  select p.id, p.username, p.display_name, p.avatar_url, latest.ran_at
  from (
    -- An imported watch run can be saved days after it happened.
    select r.user_id, max(coalesce(r.started_at, r.created_at)) as ran_at
    from public.runs r
    where not coalesce(r.is_ghost, false)
    group by r.user_id
  ) latest
  join public.profiles p on p.id = latest.user_id
  where (select auth.uid()) is not null
    and p.id <> (select auth.uid())
    and not exists (
      select 1 from public.followers f where f.follower_id = (select auth.uid()) and f.following_id = p.id)
    and not public.is_blocked_with(p.id)
  order by latest.ran_at desc
  limit least(greatest(p_limit, 0), 50);
$$;

revoke execute on function public.get_run_cards(uuid[]), public.get_runners_to_follow(integer)
  from public, anon;
grant execute on function public.get_run_cards(uuid[]), public.get_runners_to_follow(integer)
  to authenticated, service_role;
