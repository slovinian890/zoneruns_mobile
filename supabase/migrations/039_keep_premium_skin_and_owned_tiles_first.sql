-- 1. A premium hex skin is remembered when Premium runs out.
--
-- 023/024 reset premium_hex_skin to 'solid' whenever a profile stopped being
-- premium, so after a renewal the runner's color was gone for good. The
-- choice now stays on the profile. It only shows while Premium is on (see
-- get_hexes_in_bounds below), and it can only be changed while Premium is on.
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
    if not new.is_premium then
      new.premium_hex_skin := old.premium_hex_skin;
    end if;
  end if;

  return new;
end;
$$;

revoke execute on function public.protect_premium_columns() from public, anon, authenticated, service_role;

-- 2. Owned hexes never go missing when the map is zoomed out.
--
-- The API returns at most 1000 rows per request. The old version listed the
-- whole grid column by column from the left, so a bigger view lost every hex
-- on the right, owned or not, and it never looked past 200 columns. Owned
-- hexes now come from hex_claims directly and are returned first: the
-- caller's own, then everyone else's, nearest the middle of the map first.
-- The empty grid follows, and is left out once it would be over 2000 hexes
-- (they are only a few pixels wide by then).
--
-- The order is fixed, so the app can read the rest in pages.
create or replace function public.get_hexes_in_bounds(min_lat double precision, min_lng double precision, max_lat double precision, max_lng double precision)
 returns table(hex_col integer, hex_row integer, user_id uuid, username text, trail_color text, hex_skin text, level smallint, max_level smallint, bounty_total bigint, my_bounty bigint, owner_group_id uuid, group_name text, group_color text, geojson text)
 language sql
 stable
 set search_path to 'public', 'extensions'
as $function$
  with corners as (
    select
      extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_MakePoint(min_lng, min_lat), 4326), 3857) as sw,
      extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_MakePoint(max_lng, max_lat), 4326), 3857) as ne
  ),
  -- The view measured in hexes: a hex sits at x = col, y = row + col / 2.
  units as (
    select
      extensions.ST_X(c.sw) / (1.5 * public.hex_size_m()) as x0,
      extensions.ST_X(c.ne) / (1.5 * public.hex_size_m()) as x1,
      extensions.ST_Y(c.sw) / (public.hex_size_m() * sqrt(3.0)) as y0,
      extensions.ST_Y(c.ne) / (public.hex_size_m() * sqrt(3.0)) as y1
    from corners c
  ),
  area as (
    select u.*, floor(u.x0)::int - 1 as col_min, ceil(u.x1)::int + 1 as col_max
    from units u
  ),
  owned as (
    select hc.hex_col as c, hc.hex_row as r, hc.user_id = (select auth.uid()) as mine
    from area a
    join public.hex_claims hc
      on hc.hex_col between a.col_min and a.col_max
     and hc.hex_row between floor(a.y0 - hc.hex_col / 2.0)::int - 1 and ceil(a.y1 - hc.hex_col / 2.0)::int + 1
  ),
  grid_area as (
    select a.* from area a
    where (a.col_max - a.col_min + 1)::bigint * (ceil(a.y1 - a.y0)::bigint + 3) <= 2000
  ),
  empty_grid as (
    select cols.c, h.r
    from grid_area a
    cross join lateral generate_series(a.col_min, a.col_max) as cols(c)
    cross join lateral generate_series(floor(a.y0 - cols.c / 2.0)::int - 1, ceil(a.y1 - cols.c / 2.0)::int + 1) as h(r)
    where not exists (select 1 from public.hex_claims hc where hc.hex_col = cols.c and hc.hex_row = h.r)
  ),
  ranked as (
    select t.c, t.r,
      row_number() over (
        order by t.is_owned desc, t.mine desc,
          power((t.c - (a.x0 + a.x1) / 2) * 1.5, 2) + power((t.r + t.c / 2.0 - (a.y0 + a.y1) / 2) * sqrt(3.0), 2),
          t.c, t.r
      ) as pos
    from (
      select o.c, o.r, true as is_owned, coalesce(o.mine, false) as mine from owned o
      union all
      select e.c, e.r, false, false from empty_grid e
    ) t
    cross join area a
  )
  select
    k.c, k.r,
    hc.user_id, p.username, p.trail_color,
    -- A remembered skin only shows while its owner has Premium.
    case when p.is_premium then p.premium_hex_skin when p.id is not null then 'solid' end,
    hc.level, hc.max_level,
    coalesce((select sum(hb.amount) from public.hex_bounties hb where hb.hex_col = k.c and hb.hex_row = k.r), 0),
    coalesce((select sum(hb.amount) from public.hex_bounties hb where hb.hex_col = k.c and hb.hex_row = k.r and hb.placer_id = (select auth.uid())), 0),
    hc.owner_group_id, g.name, g.color,
    extensions.ST_AsGeoJSON(public.hex_polygon(k.c, k.r))
  from ranked k
  left join public.hex_claims hc on hc.hex_col = k.c and hc.hex_row = k.r
  left join public.profiles p on p.id = hc.user_id
  left join public.groups g on g.id = hc.owner_group_id
  where k.pos <= 4000
  order by k.pos;
$function$;

grant execute on function public.get_hexes_in_bounds(double precision, double precision, double precision, double precision) to authenticated;
revoke execute on function public.get_hexes_in_bounds(double precision, double precision, double precision, double precision) from public, anon;
