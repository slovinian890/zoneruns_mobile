-- The clock on the Map tab for everybody's tiles, not only your own.
--
-- The same tiles the map shows for this view, with the hours until each loses a
-- level: counted from 10 days, or from 20 when whoever holds it has Premium.
-- get_tile_clocks() (053) stays: it knows your own tiles outside the view too.
--
-- Only adds a function. Needs 053. Without it the clock only shows on your tiles.

create function public.get_tile_clocks_in_bounds(
  min_lat double precision, min_lng double precision, max_lat double precision, max_lng double precision)
returns jsonb
language sql
stable
set search_path to 'public'
as $$
  select coalesce(jsonb_agg(jsonb_build_array(hc.hex_col, hc.hex_row, greatest(0, ceil(extract(epoch from
    public.tile_fades_at(hc.kept_at, hc.faded_at, p.is_premium, p.premium_expires_at) - now()) / 3600))::int)), '[]'::jsonb)
  from public.get_hexes_in_bounds(min_lat, min_lng, max_lat, max_lng) shown
  join public.hex_claims hc on hc.hex_col = shown.hex_col and hc.hex_row = shown.hex_row
  join public.profiles p on p.id = hc.user_id;
$$;

-- New functions are open to everyone by default.
revoke execute on function
  public.get_tile_clocks_in_bounds(double precision, double precision, double precision, double precision)
from public, anon, authenticated, service_role;
grant execute on function
  public.get_tile_clocks_in_bounds(double precision, double precision, double precision, double precision)
to authenticated;
