-- A competitive run's tiles now show on its feed card for everyone. 040 hid them
-- on other people's short runs, though the Compete map shows the same tiles.
-- The first and last 200 m of the route itself stay hidden.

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
      extensions.ST_Transform(extensions.ST_StartPoint(run.line), 4326) as start_pt
    from run
  ),
  trimmed as (
    select m.*,
      case
        when m.is_mine and extensions.ST_NPoints(m.line) >= 2 then m.line
        when m.len_m >= 500 then extensions.ST_LineSubstring(m.line, 200 / m.len_m, 1 - 200 / m.len_m)
      end as shown
    from measured m
  )
  select
    t.id,
    extensions.ST_AsGeoJSON(extensions.ST_Transform(extensions.ST_Simplify(t.shown, 4, true), 4326), 5)::jsonb->'coordinates',
    case when t.start_pt is not null then jsonb_build_array(
      round(extensions.ST_X(t.start_pt)::numeric, 2), round(extensions.ST_Y(t.start_pt)::numeric, 2)) end,
    -- Everyone sees these: the Compete map already shows who holds which tile.
    coalesce(c.tiles, (
      select jsonb_agg(jsonb_build_array(hc.hex_col, hc.hex_row))
      from public.hex_claims hc where hc.run_id = t.id and hc.user_id = t.user_id
    ), '[]'::jsonb),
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

-- Claims from before 040 never saved their tiles. Where a later run has taken
-- them all over, use the tiles the route's points are in, but only when that
-- gives exactly as many as the claim captured.
update public.territory_claims c
set tiles = found.tiles
from (
  select old.id, jsonb_agg(distinct jsonb_build_array(h.col, h.h_row)) as tiles,
    count(distinct (h.col, h.h_row)) as tile_count,
    min(extensions.ST_Area(public.hex_polygon(h.col, h.h_row)::extensions.geography)) as tile_m2
  from public.territory_claims old
  join public.runs r on r.id = old.run_id
  cross join lateral jsonb_array_elements(
    case when jsonb_typeof(r.route_data->'coordinates') = 'array' then r.route_data->'coordinates' else '[]'::jsonb end) pt
  cross join lateral public.lonlat_to_hex(
    (pt->>'longitude')::double precision, (pt->>'latitude')::double precision) h
  where old.tiles is null and old.area_m2 > 0
    and not exists (select 1 from public.hex_claims hc where hc.run_id = old.run_id and hc.user_id = old.user_id)
  group by old.id
) found
where c.id = found.id and found.tile_count = round(c.area_m2 / found.tile_m2);
