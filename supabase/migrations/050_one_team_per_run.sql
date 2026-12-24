-- Every run is for one team: yourself, or one of your groups.
--
-- Until now a group's score was every tile its members held, so with five
-- groups each run counted for all five. Now a tile only counts for the group
-- it was taken for (hex_claims.owner_group_id).
--
--  * runs.group_id says who a run was for. It starts as the group you were
--    running for when the run was saved (profiles.active_group_id) and can be
--    changed for 24 hours after the run, like the Competitive switch. The tiles
--    the run took move along.
--  * Making a run competitive takes tiles for the run's own team, not for
--    whichever group is chosen by then.
--  * All group scores and the group map only count tiles taken for that group,
--    by people who are still in it.
--
-- No function changes its arguments or its columns, so the website and older
-- versions of the app keep working.

-- ── Who a run is for ──
alter table public.runs add column group_id uuid references public.groups(id) on delete set null;
create index idx_runs_group on public.runs using btree (group_id) where group_id is not null;

-- How many of the lost tiles belonged to which group: {"group id": tiles}.
alter table public.attack_notifications add column group_zones jsonb;

-- Before the triggers below, which would refuse to touch older runs. Keeps
-- what people already have in the group they run for.
update public.runs r
  set group_id = gm.group_id
  from public.profiles p
  join public.group_members gm on gm.user_id = p.id and gm.group_id = p.active_group_id
  where r.user_id = p.id and r.created_at >= gm.joined_at;

update public.hex_claims hc
  set owner_group_id = p.active_group_id
  from public.profiles p
  where hc.user_id = p.id and hc.owner_group_id is null and p.active_group_id is not null;

-- People can write to their own runs directly, so the rules live in a trigger.
create function public.guard_run_group()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if tg_op = 'INSERT' then
    new.group_id := (select active_group_id from public.profiles where id = new.user_id);
    return new;
  end if;

  if new.group_id is not distinct from old.group_id then
    return new;
  end if;
  -- The group itself was just deleted.
  if new.group_id is null and not exists (select 1 from public.groups where id = old.group_id) then
    return new;
  end if;
  if coalesce(old.started_at, old.created_at) < now() - interval '24 hours' then
    raise exception 'run_group_too_old';
  end if;
  if new.group_id is not null and not exists (
    select 1 from public.group_members where group_id = new.group_id and user_id = new.user_id
  ) then
    raise exception 'run_group_not_member';
  end if;
  return new;
end;
$$;

create trigger trg_guard_run_group
before insert or update of group_id on public.runs
for each row execute function public.guard_run_group();

create function public.move_run_tiles_to_group()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  -- A run also marks the rival tiles it weakened. Those aren't its runner's to move.
  update public.hex_claims
    set owner_group_id = new.group_id
    where run_id = new.id and user_id = new.user_id;
  return null;
end;
$$;

create trigger trg_move_run_tiles_to_group
after update of group_id on public.runs
for each row when (new.group_id is distinct from old.group_id)
execute function public.move_run_tiles_to_group();

-- ── Scores ──
-- What each group won and lost in the last 7 days. For the two functions below only.
create function public.group_week_changes()
returns table(group_id uuid, won_m2 numeric, lost_m2 numeric, tiles bigint)
language sql
stable
security definer
set search_path to 'public', 'extensions'
as $$
  select moved.group_id, sum(moved.won_m2), sum(moved.lost_m2), sum(moved.tiles)::bigint
  from (
    select r.group_id, r.user_id, tc.area_m2 as won_m2, 0::numeric as lost_m2,
      public.claimed_tile_count(tc.area_m2, tc.geom) as tiles
    from public.territory_claims tc
    join public.runs r on r.id = tc.run_id
    where tc.created_at >= now() - interval '7 days' and r.group_id is not null
    union all
    select lost.key::uuid, an.victim_id, 0, an.area_m2 * lost.value::int / nullif(an.zones_lost, 0), -lost.value::int
    from public.attack_notifications an
    cross join lateral jsonb_each_text(an.group_zones) as lost
    where an.created_at >= now() - interval '7 days'
  ) moved
  join public.group_members gm on gm.group_id = moved.group_id and gm.user_id = moved.user_id
  group by moved.group_id;
$$;

revoke execute on function
  public.guard_run_group(),
  public.move_run_tiles_to_group(),
  public.group_week_changes()
from public, anon, authenticated, service_role;

create or replace function public.get_group_stats(p_group_id uuid)
returns table(user_id uuid, username text, display_name text, avatar_url text, area_m2 numeric)
language sql
stable
set search_path to 'public', 'extensions'
as $$
  select p.id, p.username, p.display_name, p.avatar_url, coalesce(held.area_m2, 0)
  from public.group_members gm
  join public.profiles p on p.id = gm.user_id
  left join lateral (
    select sum(extensions.ST_Area(public.hex_polygon(hc.hex_col, hc.hex_row)::extensions.geography))::numeric as area_m2
    from public.hex_claims hc
    where hc.user_id = gm.user_id and hc.owner_group_id = gm.group_id
  ) held on true
  where gm.group_id = p_group_id
  order by coalesce(held.area_m2, 0) desc;
$$;

create or replace function public.get_group_leaderboard(p_limit integer default 20)
returns table(group_id uuid, name text, color text, member_count integer, total_area_m2 numeric, rank bigint)
language sql
stable
set search_path to 'public', 'extensions'
as $$
  select g.id, g.name, g.color, g.member_count, coalesce(held.area_m2, 0) as total_area_m2,
    rank() over (order by coalesce(held.area_m2, 0) desc)
  from public.groups g
  left join lateral (
    select sum(extensions.ST_Area(public.hex_polygon(hc.hex_col, hc.hex_row)::extensions.geography))::numeric as area_m2
    from public.hex_claims hc
    join public.group_members gm on gm.group_id = hc.owner_group_id and gm.user_id = hc.user_id
    where hc.owner_group_id = g.id
  ) held on true
  where g.is_public
  order by total_area_m2 desc
  limit p_limit;
$$;

create or replace function public.get_weekly_group_leaderboard(p_limit integer default 20)
returns table(group_id uuid, name text, color text, member_count integer, gained_m2 numeric, lost_m2 numeric, net_m2 numeric, rank bigint)
language sql
stable
security definer
set search_path to 'public', 'extensions'
as $$
  select g.id, g.name, g.color, g.member_count, w.won_m2, w.lost_m2, w.won_m2 - w.lost_m2 as net_m2,
    rank() over (order by w.won_m2 - w.lost_m2 desc)
  from public.groups g
  join public.group_week_changes() w on w.group_id = g.id
  where g.is_public and (w.won_m2 > 0 or w.lost_m2 > 0)
  order by net_m2 desc
  limit p_limit;
$$;

create or replace function public.get_group_territories_in_bounds(
  min_lat double precision, min_lng double precision, max_lat double precision, max_lng double precision)
returns table(group_id uuid, name text, color text, area_m2 numeric, geojson text)
language sql
stable
set search_path to 'public', 'extensions'
as $$
  with envelope as (
    select extensions.ST_MakeEnvelope(min_lng, min_lat, max_lng, max_lat, 4326) as env
  ),
  group_geom as (
    select g.id, g.name, g.color,
      sum(extensions.ST_Area(tile.geom::extensions.geography))::numeric as area_m2,
      extensions.ST_Union(tile.geom) as geom
    from public.groups g
    join public.hex_claims hc on hc.owner_group_id = g.id
    join public.group_members gm on gm.group_id = g.id and gm.user_id = hc.user_id
    cross join lateral (select public.hex_polygon(hc.hex_col, hc.hex_row) as geom) tile
    where g.is_public
    group by g.id, g.name, g.color
  )
  select gg.id, gg.name, gg.color, gg.area_m2,
    extensions.ST_AsGeoJSON(extensions.ST_Intersection(gg.geom, e.env))
  from group_geom gg, envelope e
  where extensions.ST_Intersects(gg.geom, e.env);
$$;

-- ── The bigger functions, patched in place (see 035 for why) ──
-- Fails loudly, changing nothing, if one of them isn't what it expects.
do $patch$
declare
  v_patch record;
  v_def text;
  v_found int;
  v_phone constant regprocedure := 'public.claim_territory_from_run(uuid, text)'::regprocedure;
  v_watch constant regprocedure := 'public.claim_territory_for_user(uuid, uuid, text)'::regprocedure;
  v_cards constant regprocedure := 'public.get_run_cards(uuid[])'::regprocedure;
  v_activity constant regprocedure := 'public.get_runner_activity(uuid[])'::regprocedure;
  v_board constant regprocedure := 'public.get_tile_board(boolean, boolean, integer)'::regprocedure;
  v_map constant regprocedure
    := 'public.get_group_hexes_in_bounds(double precision, double precision, double precision, double precision)'::regprocedure;

  v_team_old constant text :=
$old$  v_color := coalesce(v_color, '#5B7EA4');
$old$;
  v_team_new constant text := v_team_old ||
$new$
  -- The team this run was for, unless its runner has left it. Empty is running for yourself.
  v_group_id := (
    select r.group_id from public.runs r
    join public.group_members gm on gm.group_id = r.group_id and gm.user_id = r.user_id
    where r.id = p_run_id
  );
$new$;

  v_alert_old constant text :=
$old$run_id, area_m2, zones_lost, place_label)
        values$old$;
  v_alert_new constant text :=
$new$run_id, area_m2, zones_lost, place_label, group_zones)
        values$new$;
  v_zones_old constant text := $old$v_victim.flipped_count, p_place_label);$old$;
  v_zones_new constant text :=
$new$v_victim.flipped_count, p_place_label,
           (select jsonb_object_agg(lost.ogid, lost.zones) from (
              select ogid, count(*) as zones from tmp_before_hex
              where owner = v_victim.victim_id and ogid is not null and lvl = 1
                and not public.is_hex_ally(owner, ogid, v_user_id, v_group_id)
              group by ogid) lost));$new$;
begin
  for v_patch in
    select * from (values
      (v_phone, 1, v_team_old, v_team_new),
      (v_watch, 1, v_team_old, v_team_new),
      (v_phone, 2, v_alert_old, v_alert_new),
      (v_watch, 1, v_alert_old, v_alert_new),
      (v_phone, 2, v_zones_old, v_zones_new),
      (v_watch, 1, v_zones_old, v_zones_new),
      (v_cards, 1, $old$select r.id, r.user_id, r.distance_km,$old$, $new$select r.id, r.user_id, r.group_id, r.distance_km,$new$),
      (v_cards, 1,
$old$  left join public.profiles p on p.id = t.user_id
  left join public.groups g on g.id = p.active_group_id;$old$,
$new$  left join public.groups g on g.id = t.group_id;$new$),
      (v_activity, 1, $old$public.claimed_tile_count(c.area_m2, c.geom) as tiles$old$,
        $new$public.claimed_tile_count(c.area_m2, c.geom) as tiles, r.group_id$new$),
      (v_activity, 1, $old$g.id = p.active_group_id$old$, $new$g.id = claim.group_id$new$),
      (v_board, 1,
$old$  board as ($old$,
$new$  -- Only the tiles taken for the group, by people who are still in it.
  group_tiles as (
    select hc.owner_group_id as group_id, count(*) as tiles
    from public.hex_claims hc
    join public.group_members gm on gm.group_id = hc.owner_group_id and gm.user_id = hc.user_id
    where p_groups and not p_week
    group by hc.owner_group_id
    union all
    select w.group_id, w.tiles from public.group_week_changes() w where p_groups and p_week
  ),
  board as ($new$),
      (v_board, 1,
$old$g.member_count, sum(rt.tiles)::int
    from public.groups g
    join public.group_members gm on gm.group_id = g.id
    join runner_tiles rt on rt.user_id = gm.user_id
    where p_groups and g.is_public
    group by g.id$old$,
$new$g.member_count, gt.tiles::int
    from public.groups g
    join group_tiles gt on gt.group_id = g.id
    where p_groups and g.is_public$new$),
      (v_map, 1,
$old$  join public.group_members gm on gm.user_id = hc.user_id
  join public.groups g on g.id = gm.group_id and g.is_public = true$old$,
$new$  join public.group_members gm on gm.user_id = hc.user_id and gm.group_id = hc.owner_group_id
  join public.groups g on g.id = gm.group_id and g.is_public = true$new$)
    ) as t(fn, times, old_code, new_code)
  loop
    v_def := replace(pg_get_functiondef(v_patch.fn), E'\r\n', E'\n');
    v_found := (length(v_def) - length(replace(v_def, v_patch.old_code, ''))) / length(v_patch.old_code);

    if v_found <> v_patch.times then
      raise exception 'Cannot patch %: the expected code was found % times, not %', v_patch.fn, v_found, v_patch.times;
    end if;

    execute replace(v_def, v_patch.old_code, v_patch.new_code);
  end loop;
end;
$patch$;
