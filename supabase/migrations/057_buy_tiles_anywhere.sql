-- With Premium, 30 free tiles a day instead of 10, and anywhere on the map:
-- they no longer have to touch land of your side.
--
-- The rest of 056 stays: the prices, and the 24 hours in which only a run can
-- take a tile that was just fought over. Replacing the function keeps its rights.
--
-- New: a tile outside the world map is refused. Only land inside it could be
-- touched before, so nobody had to check.

create or replace function public.tile_offer(p_user_id uuid, p_hexes jsonb)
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
  c_a_day constant int := 30;
  c_edge constant float8 := 20037508;
  v_wanted int;
  v_left int;
  v_offer jsonb;
begin
  if not exists (
    select 1 from public.profiles
    where id = p_user_id and is_premium and (premium_expires_at is null or premium_expires_at > now())
  ) then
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

  -- The map ends at c_edge metres from its middle.
  if exists (
    select 1 from jsonb_array_elements(p_hexes) hex
    where abs(1.5 * (hex->>'col')::float8) * public.hex_size_m() > c_edge
       or abs(sqrt(3.0::float8) * ((hex->>'col')::float8 / 2 + (hex->>'row')::float8)) * public.hex_size_m() > c_edge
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
