-- Path-mode claims (any run that doesn't close a >=300m^2 loop back near its
-- own start -- i.e. almost every normal run) only ever inserted hexes with
-- no owner at all:
--
--   where owner is null
--   on conflict (hex_col, hex_row) do nothing
--
-- Running back over ground you *already* own was a complete no-op: no
-- feedback, no benefit -- same as not running there. Closed-loop mode
-- already heals your own hex back to its fortified ceiling on revisit (see
-- 016_fortify_and_bounty.sql's "running over your own hex still heals it"),
-- path mode just never got the equivalent.
--
-- Fix, per Filip: running through your own already-captured tile in path
-- mode now does exactly what fortify_hex() does -- raises the hex's level
-- ceiling (max_level) by one, capped at 10 (see 021_hex_level_10.sql), and
-- heals level to match -- for free instead of spending coins. Deliberate
-- tradeoff: this makes the paid
-- Fortify button largely redundant for anyone willing to jog over their own
-- territory instead, tempered only by the existing one-claim-per-day limit
-- (claim_territory_from_run already refuses a second claim the same day,
-- so this can't be grinded more than once daily). Flagging it here in case
-- that's not the intended balance long-term.
--
-- A path claim still never touches another player's hex (unchanged) --
-- only hexes this runner already owns before this claim are affected.
--
-- Everything else is copied verbatim from 027_fix_hex_area_latitude_bug.sql.

create or replace function public.claim_territory_from_run(p_run_id uuid, p_place_label text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  v_user_id uuid;
  v_group_id uuid;
  v_username text;
  v_display_name text;
  v_route jsonb;
  v_is_ghost boolean;
  v_is_premium boolean;
  v_last_ghost_date date;
  v_run_time time;
  v_is_night boolean;
  v_new_hex_level smallint;
  v_new_hex_start_level smallint;
  v_coords jsonb;
  v_n int;
  v_first extensions.geometry;
  v_last extensions.geometry;
  v_close_dist_m numeric;
  v_ring extensions.geometry;
  v_polygon extensions.geometry;
  v_poly3857 extensions.geometry;
  v_route_line extensions.geometry;
  v_line3857 extensions.geometry;
  v_interior_mode boolean;
  v_claim_mode text;
  v_claim_geom extensions.geometry;
  v_area_m2 numeric;
  v_color text;
  v_hex_sz double precision := public.hex_size_m();
  v_hex_area_m2 numeric;
  v_gained_hexes int;
  v_leveled_hexes int; -- NEW: own hexes healed/leveled-up for free in path mode
  v_weakened_hexes int;
  v_neutralized_hexes int;
  v_bounty_earned int;
  v_victim record;
  v_affected_user uuid;
  v_union_geom extensions.geometry;
  v_hex_count int;
  v_stolen jsonb := '[]'::jsonb;
  min_area_m2 constant numeric := 300;
  close_threshold_m constant numeric := 40;
  min_points constant int := 8;
begin
  if exists (select 1 from public.territory_claims where run_id = p_run_id) then
    return jsonb_build_object('success', false, 'reason', 'already_claimed');
  end if;

  select user_id, route_data, is_ghost, run_time into v_user_id, v_route, v_is_ghost, v_run_time from public.runs where id = p_run_id;

  if v_user_id is null then
    return jsonb_build_object('success', false, 'reason', 'run_not_found');
  end if;

  if v_user_id <> auth.uid() then
    return jsonb_build_object('success', false, 'reason', 'not_owner');
  end if;

  v_is_night := coalesce(v_run_time >= time '21:00' or v_run_time < time '06:00', false);
  v_new_hex_level := case when v_is_night then 3 else 2 end;
  v_new_hex_start_level := case when v_is_night then 2 else 1 end;

  if exists (
    select 1 from public.territory_claims
    where user_id = v_user_id and created_at::date = current_date
  ) then
    return jsonb_build_object('success', false, 'reason', 'daily_limit_reached');
  end if;

  select is_premium into v_is_premium from public.profiles where id = v_user_id;

  if v_is_ghost and not coalesce(v_is_premium, false) then
    select last_ghost_run_date into v_last_ghost_date from public.user_stats where user_id = v_user_id;
    if v_last_ghost_date = current_date then
      v_is_ghost := false;
    end if;
  end if;

  v_coords := v_route -> 'coordinates';
  v_n := coalesce(jsonb_array_length(v_coords), 0);

  if v_n < min_points then
    return jsonb_build_object('success', false, 'reason', 'too_few_points');
  end if;

  v_first := extensions.ST_SetSRID(extensions.ST_MakePoint(
    (v_coords->0->>'longitude')::double precision,
    (v_coords->0->>'latitude')::double precision), 4326);
  v_last := extensions.ST_SetSRID(extensions.ST_MakePoint(
    (v_coords->(v_n-1)->>'longitude')::double precision,
    (v_coords->(v_n-1)->>'latitude')::double precision), 4326);

  v_close_dist_m := extensions.ST_Distance(v_first::extensions.geography, v_last::extensions.geography);

  select extensions.ST_MakeLine(array_agg(
      extensions.ST_SetSRID(extensions.ST_MakePoint(
        (pt->>'longitude')::double precision,
        (pt->>'latitude')::double precision), 4326)
      order by ord))
  into v_route_line
  from jsonb_array_elements(v_coords) with ordinality as t(pt, ord);

  v_interior_mode := false;
  if v_close_dist_m <= close_threshold_m then
    select extensions.ST_MakeLine(array_agg(
        extensions.ST_SetSRID(extensions.ST_MakePoint(
          (pt->>'longitude')::double precision,
          (pt->>'latitude')::double precision), 4326)
        order by ord)
        || array[v_first]
      )
    into v_ring
    from jsonb_array_elements(v_coords) with ordinality as t(pt, ord);

    v_polygon := extensions.ST_MakeValid(extensions.ST_MakePolygon(v_ring));
    v_polygon := extensions.ST_CollectionExtract(v_polygon, 3);
    v_polygon := extensions.ST_Multi(v_polygon);

    if v_polygon is not null and not extensions.ST_IsEmpty(v_polygon) then
      v_area_m2 := extensions.ST_Area(v_polygon::extensions.geography);
      if v_area_m2 >= min_area_m2 then
        v_interior_mode := true;
      end if;
    end if;
  end if;

  select trail_color, username, display_name, active_group_id into v_color, v_username, v_display_name, v_group_id
  from public.profiles where id = v_user_id;
  v_color := coalesce(v_color, '#5B7EA4');

  create temporary table tmp_before_hex (
    hex_col int, hex_row int, owner uuid, ogid uuid, lvl smallint
  ) on commit drop;

  if v_interior_mode then
    v_claim_mode := 'loop';
    v_poly3857 := extensions.ST_Transform(v_polygon, 3857);

    insert into tmp_before_hex (hex_col, hex_row, owner, ogid, lvl)
    with cols as (
      select generate_series(
        floor(extensions.ST_XMin(v_poly3857) / (1.5 * v_hex_sz))::int - 1,
        ceil(extensions.ST_XMax(v_poly3857) / (1.5 * v_hex_sz))::int + 1
      ) as col
    ),
    cells as (
      select cols.col, gs.h_row
      from cols,
      lateral generate_series(
        floor(least(
          extensions.ST_YMin(v_poly3857) / (v_hex_sz * sqrt(3.0)) - cols.col / 2.0,
          extensions.ST_YMax(v_poly3857) / (v_hex_sz * sqrt(3.0)) - cols.col / 2.0
        ))::int - 1,
        ceil(greatest(
          extensions.ST_YMin(v_poly3857) / (v_hex_sz * sqrt(3.0)) - cols.col / 2.0,
          extensions.ST_YMax(v_poly3857) / (v_hex_sz * sqrt(3.0)) - cols.col / 2.0
        ))::int + 1
      ) as gs(h_row)
    )
    select cells.col, cells.h_row, hc.user_id, hc.owner_group_id, hc.level
    from cells
    left join public.hex_claims hc on hc.hex_col = cells.col and hc.hex_row = cells.h_row
    where extensions.ST_Intersects(public.hex_polygon(cells.col, cells.h_row), v_polygon)
    limit 5000;
  else
    v_claim_mode := 'path';
    v_line3857 := extensions.ST_Transform(v_route_line, 3857);

    insert into tmp_before_hex (hex_col, hex_row, owner, ogid, lvl)
    with cols as (
      select generate_series(
        floor(extensions.ST_XMin(v_line3857) / (1.5 * v_hex_sz))::int - 1,
        ceil(extensions.ST_XMax(v_line3857) / (1.5 * v_hex_sz))::int + 1
      ) as col
    ),
    cells as (
      select cols.col, gs.h_row
      from cols,
      lateral generate_series(
        floor(least(
          extensions.ST_YMin(v_line3857) / (v_hex_sz * sqrt(3.0)) - cols.col / 2.0,
          extensions.ST_YMax(v_line3857) / (v_hex_sz * sqrt(3.0)) - cols.col / 2.0
        ))::int - 1,
        ceil(greatest(
          extensions.ST_YMin(v_line3857) / (v_hex_sz * sqrt(3.0)) - cols.col / 2.0,
          extensions.ST_YMax(v_line3857) / (v_hex_sz * sqrt(3.0)) - cols.col / 2.0
        ))::int + 1
      ) as gs(h_row)
    )
    select cells.col, cells.h_row, hc.user_id, hc.owner_group_id, hc.level
    from cells
    left join public.hex_claims hc on hc.hex_col = cells.col and hc.hex_row = cells.h_row
    where extensions.ST_Intersects(public.hex_polygon(cells.col, cells.h_row), v_route_line)
    limit 5000;
  end if;

  select extensions.ST_Area(public.hex_polygon(hex_col, hex_row)::extensions.geography)
    into v_hex_area_m2
    from tmp_before_hex
    limit 1;
  v_hex_area_m2 := coalesce(v_hex_area_m2, extensions.ST_Area(public.hex_polygon(0, 0)::extensions.geography));

  v_leveled_hexes := 0;

  if v_interior_mode then
    insert into public.hex_claims (hex_col, hex_row, user_id, run_id, level, max_level, owner_group_id, claimed_at)
    select hex_col, hex_row, v_user_id, p_run_id, v_new_hex_start_level, v_new_hex_level, v_group_id, now()
    from tmp_before_hex
    on conflict (hex_col, hex_row) do update
    set
      level = case
        when public.is_hex_ally(hex_claims.user_id, hex_claims.owner_group_id, v_user_id, v_group_id) then hex_claims.max_level
        else hex_claims.level - 1
      end,
      owner_group_id = case
        when public.is_hex_ally(hex_claims.user_id, hex_claims.owner_group_id, v_user_id, v_group_id) then v_group_id
        else hex_claims.owner_group_id
      end,
      user_id = case
        when public.is_hex_ally(hex_claims.user_id, hex_claims.owner_group_id, v_user_id, v_group_id) then v_user_id
        else hex_claims.user_id
      end,
      run_id = p_run_id,
      claimed_at = now()
    where public.is_hex_ally(hex_claims.user_id, hex_claims.owner_group_id, v_user_id, v_group_id) or hex_claims.level > 1;

    delete from public.hex_claims hc
    using tmp_before_hex t
    where hc.hex_col = t.hex_col and hc.hex_row = t.hex_row
      and t.owner is not null and not public.is_hex_ally(t.owner, t.ogid, v_user_id, v_group_id) and t.lvl = 1;

    insert into public.hex_flip_events (hex_col, hex_row)
    select hex_col, hex_row from tmp_before_hex
    where owner is not null and not public.is_hex_ally(owner, ogid, v_user_id, v_group_id);

    if random() < 0.02 then
      delete from public.hex_flip_events where flipped_at < now() - interval '30 days';
    end if;

    select coalesce(sum(hb.amount), 0) into v_bounty_earned
    from public.hex_bounties hb
    join tmp_before_hex t on t.hex_col = hb.hex_col and t.hex_row = hb.hex_row
    where t.owner is not null and not public.is_hex_ally(t.owner, t.ogid, v_user_id, v_group_id) and t.lvl = 1;

    if v_bounty_earned > 0 then
      update public.user_stats set coins = coins + v_bounty_earned where user_id = v_user_id;

      insert into public.coin_transactions (user_id, run_id, amount, distance_km, kind)
      values (v_user_id, p_run_id, v_bounty_earned, 0, 'bounty_payout');

      delete from public.hex_bounties hb
      using tmp_before_hex t
      where hb.hex_col = t.hex_col and hb.hex_row = t.hex_row
        and t.owner is not null and not public.is_hex_ally(t.owner, t.ogid, v_user_id, v_group_id) and t.lvl = 1;
    end if;

    select count(*) into v_gained_hexes from tmp_before_hex where owner is null;

    select count(*) into v_weakened_hexes
    from tmp_before_hex
    where owner is not null and not public.is_hex_ally(owner, ogid, v_user_id, v_group_id) and lvl > 1;

    select count(*) into v_neutralized_hexes
    from tmp_before_hex
    where owner is not null and not public.is_hex_ally(owner, ogid, v_user_id, v_group_id) and lvl = 1;

    for v_victim in
      select owner as victim_id, count(*) as flipped_count
      from tmp_before_hex
      where owner is not null and not public.is_hex_ally(owner, ogid, v_user_id, v_group_id) and lvl = 1
      group by owner
    loop
      v_stolen := v_stolen || jsonb_build_object(
        'user_id', v_victim.victim_id,
        'area_m2', round((v_victim.flipped_count * v_hex_area_m2)::numeric, 1),
        'zones_lost', v_victim.flipped_count
      );

      if not v_is_ghost then
        insert into public.attack_notifications
          (victim_id, attacker_id, attacker_username, attacker_display_name, run_id, area_m2, zones_lost, place_label)
        values
          (v_victim.victim_id, v_user_id, v_username, v_display_name, p_run_id,
           round((v_victim.flipped_count * v_hex_area_m2)::numeric, 1), v_victim.flipped_count, p_place_label);
      end if;
    end loop;

    v_claim_geom := v_polygon;
  else
    insert into public.hex_claims (hex_col, hex_row, user_id, run_id, level, max_level, owner_group_id, claimed_at)
    select hex_col, hex_row, v_user_id, p_run_id, v_new_hex_start_level, v_new_hex_level, v_group_id, now()
    from tmp_before_hex
    where owner is null
    on conflict (hex_col, hex_row) do nothing;

    get diagnostics v_gained_hexes = row_count;

    -- NEW: path mode never touches anyone else's hex (unchanged) -- but a
    -- hex that was already this runner's own gets the same free level-up
    -- fortify_hex() sells for coins: ceiling (max_level) up by one, level
    -- healed to match, capped at the same absolute ceiling of 10. Only
    -- hexes strictly below that cap are touched, so re-running a maxed-out
    -- hex is a harmless no-op.
    update public.hex_claims hc
      set level = least(hc.max_level + 1, 10),
          max_level = least(hc.max_level + 1, 10),
          run_id = p_run_id,
          claimed_at = now()
      from tmp_before_hex t
      where hc.hex_col = t.hex_col and hc.hex_row = t.hex_row
        and t.owner = v_user_id and hc.max_level < 10;

    get diagnostics v_leveled_hexes = row_count;

    v_weakened_hexes := 0;
    v_neutralized_hexes := 0;
    v_bounty_earned := 0;

    select extensions.ST_Multi(extensions.ST_Union(public.hex_polygon(hex_col, hex_row)))
      into v_claim_geom
      from tmp_before_hex;
  end if;

  for v_affected_user in
    select v_user_id
    union
    select distinct owner from tmp_before_hex
      where v_interior_mode and owner is not null and not public.is_hex_ally(owner, ogid, v_user_id, v_group_id) and lvl = 1
  loop
    select extensions.ST_Multi(extensions.ST_Union(public.hex_polygon(hex_col, hex_row))), count(*)
      into v_union_geom, v_hex_count
      from public.hex_claims
      where user_id = v_affected_user;

    if v_hex_count > 0 then
      insert into public.user_territory (user_id, geom, area_m2, color, updated_at)
      values (v_affected_user, v_union_geom, extensions.ST_Area(v_union_geom::extensions.geography),
              coalesce((select trail_color from public.profiles where id = v_affected_user), '#5B7EA4'), now())
      on conflict (user_id) do update
        set geom = excluded.geom, area_m2 = excluded.area_m2, updated_at = now();
    else
      delete from public.user_territory where user_id = v_affected_user;
    end if;
  end loop;

  if v_is_ghost then
    update public.user_stats set last_ghost_run_date = current_date where user_id = v_user_id;
  end if;

  insert into public.territory_claims (user_id, run_id, geom, area_m2, stolen_from)
  values (v_user_id, p_run_id, v_claim_geom, round((v_gained_hexes * v_hex_area_m2)::numeric, 1), v_stolen);

  return jsonb_build_object(
    'success', true,
    'claim_mode', v_claim_mode,
    'claimed_hex_count', v_gained_hexes,
    'claimed_area_m2', round((v_gained_hexes * v_hex_area_m2)::numeric, 1),
    'leveled_up_hex_count', v_leveled_hexes,
    'weakened_count', v_weakened_hexes,
    'neutralized_count', v_neutralized_hexes,
    'bounty_earned', v_bounty_earned,
    'total_area_m2', round(coalesce((select area_m2 from public.user_territory where user_id = v_user_id), 0)::numeric, 1),
    'stolen', v_stolen,
    'night_bonus', (v_is_night and v_gained_hexes > 0),
    'ghost_active', v_is_ghost
  );
end;
$function$;
