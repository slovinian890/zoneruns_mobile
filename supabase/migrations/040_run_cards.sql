-- Feed run cards: real map, the run's tiles, and running reactions.
--
-- 1. territory_claims remembers what a run did to the tiles at the moment it
--    claimed. hex_claims only knows the LATEST run to touch a tile, so an old
--    post's numbers would otherwise shrink every time someone runs past.
-- 2. get_run_cards() returns what a card may show. The first and last 200 m of
--    a route are cut here, not in the app, so they never reach other phones.
--    Runners get their own runs uncut.
-- 3. post_likes gets a reaction. Older app builds keep inserting plain likes,
--    which count as 'fire'.

alter table public.territory_claims
  add column if not exists tiles jsonb,
  add column if not exists weakened_count integer;

create index if not exists idx_hex_claims_run on public.hex_claims (run_id);

create or replace function public.snapshot_claim_tiles()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  -- Tiles the runner now holds carry their id; a weakened tile keeps its owner.
  select
    coalesce(jsonb_agg(jsonb_build_array(hc.hex_col, hc.hex_row)) filter (where hc.user_id = new.user_id), '[]'::jsonb),
    count(*) filter (where hc.user_id <> new.user_id)
  into new.tiles, new.weakened_count
  from public.hex_claims hc
  where hc.run_id = new.run_id;
  return new;
exception when others then
  -- Only decoration for the feed: never let it stop a claim.
  return new;
end;
$$;

revoke execute on function public.snapshot_claim_tiles() from public, anon, authenticated;

drop trigger if exists trg_snapshot_claim_tiles on public.territory_claims;
create trigger trg_snapshot_claim_tiles
  before insert on public.territory_claims
  for each row execute function public.snapshot_claim_tiles();

-- Runs as the caller, so private groups stay hidden from non-members.
create or replace function public.get_run_cards(p_run_ids uuid[])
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
  group_color text
)
language sql
stable
set search_path to 'public', 'extensions'
as $$
  with run as (
    select r.id, r.user_id, l.line, coalesce(r.user_id = (select auth.uid()), false) as is_mine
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
    g.name,
    g.color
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

revoke execute on function public.get_run_cards(uuid[]) from public, anon;
grant execute on function public.get_run_cards(uuid[]) to authenticated;

alter table public.post_likes
  add column if not exists reaction text not null default 'fire';
alter table public.post_likes drop constraint if exists post_likes_reaction_check;
alter table public.post_likes
  add constraint post_likes_reaction_check check (reaction in ('fire', 'crown', 'swords', 'skull'));

drop policy if exists "Users can change own reaction" on public.post_likes;
create policy "Users can change own reaction"
  on public.post_likes for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
