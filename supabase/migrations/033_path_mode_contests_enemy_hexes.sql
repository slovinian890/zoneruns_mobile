-- Bug: a path-mode run (any run that doesn't close a real loop -- see
-- 026_path_claim_mode.sql) that crosses a hex someone else already owns
-- does *nothing* to it, full stop. 026 made that an explicit design choice
-- ("path mode ... never steals, weakens, or neutralizes a hex someone
-- already holds"), but that's wrong: the hex-defense system
-- (012_hex_defense_levels.sql) is the entire point of the game, and a
-- runner who deliberately runs across an enemy's level-8 hex expects it to
-- take a hit, not sit there completely unaffected because the run happened
-- to be a straight path instead of a closed loop. Verified live: a fresh
-- account running once across another account's owned hex left its level
-- completely unchanged.
--
-- Fix: path mode now attacks an owned-by-someone-else hex it crosses
-- exactly like a loop claim attacks everything inside its polygon -- one
-- level knocked off per pass, or neutralized (ownership cleared) on a
-- finishing hit at level 1. The free "claim an *unowned* hex on first
-- touch" behavior still never required a loop (that part of 026 was fine
-- and is unchanged), and the free level-up of your own already-owned hex
-- from 031_path_mode_levels_own_hexes.sql is untouched too -- this only
-- adds the missing enemy-hex branch alongside it. An allied clanmate's hex
-- is still never attacked (same is_hex_ally() test loop mode uses).
--
-- Copied from the interior/loop branch of claim_territory_from_run: the
-- weaken/neutralize-by-delete pair, the flip-event log, the bounty payout,
-- and the victim attack_notification -- all of it already existed for loop
-- claims, just split into two targeted UPDATEs here instead of one CASE
-- (because path mode's own-hex perk is "+1 to the ceiling", not loop
-- mode's "heal to current ceiling", so the two can't share one statement).
-- The per-user territory recompute loop at the bottom is widened to run
-- for a neutralized victim in path mode too, not just loop mode.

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
  v_leveled_hexes int; -- own hexes healed/leveled-up for free in path mode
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

  -- Ghost Run's own daily allowance, independent of the claim limit above
  -- (from 019_ghost_run_daily_limit.sql) -- skipped entirely for premium,
  -- so it can never downgrade them.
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

  -- Raw path the runner actually covered, open (no closing segment).
  -- Built unconditionally -- path mode needs it, and it's cheap either way.
  select extensions.ST_MakeLine(array_agg(
      extensions.ST_SetSRID(extensions.ST_MakePoint(
        (pt->>'longitude')::double precision,
        (pt->>'latitude')::double precision), 4326)
      order by ord))
  into v_route_line
  from jsonb_array_elements(v_coords) with ordinality as t(pt, ord);

  -- Only even attempt a fillable interior if the loop actually closed.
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

    -- Every hex this run actually damaged (weakened a level, or finished it
    -- off) logs one flip event -- the raw signal behind the premium heat map.
    insert into public.hex_flip_events (hex_col, hex_row)
    select hex_col, hex_row from tmp_before_hex
    where owner is not null and not public.is_hex_ally(owner, ogid, v_user_id, v_group_id);

    -- Amortized cleanup instead of a scheduled job -- cheap, and bounds the
    -- table's growth without needing pg_cron set up for a school project.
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
    -- Path mode: claim any hex nobody owns yet -- still never requires a
    -- closed loop (unchanged since 026_path_claim_mode.sql).
    insert into public.hex_claims (hex_col, hex_row, user_id, run_id, level, max_level, owner_group_id, claimed_at)
    select hex_col, hex_row, v_user_id, p_run_id, v_new_hex_start_level, v_new_hex_level, v_group_id, now()
    from tmp_before_hex
    where owner is null
    on conflict (hex_col, hex_row) do nothing; -- a concurrent claim may have taken it a moment ago -- skip, don't steal it

    get diagnostics v_gained_hexes = row_count;

    -- Your own (or allied-clan) hex this path re-crosses: free level-up,
    -- unchanged from 031_path_mode_levels_own_hexes.sql. Ceiling (max_level)
    -- up by one, level healed to match, capped at 10. Only hexes strictly
    -- below that cap are touched, so re-running a maxed-out hex is a
    -- harmless no-op.
    update public.hex_claims hc
      set level = least(hc.max_level + 1, 10),
          max_level = least(hc.max_level + 1, 10),
          run_id = p_run_id,
          claimed_at = now()
      from tmp_before_hex t
      where hc.hex_col = t.hex_col and hc.hex_row = t.hex_row
        and t.owner = v_user_id and hc.max_level < 10;

    get diagnostics v_leveled_hexes = row_count;

    -- FIXED: an enemy's hex the path actually crosses is now attacked --
    -- one level knocked off per pass, exactly like crossing it inside a
    -- closed loop above. Previously this was a hard no-op by design (see
    -- 026_path_claim_mode.sql's header comment), which meant simply running
    -- across someone's territory never contested it at all unless you
    -- looped all the way around it first.
    update public.hex_claims hc
      set level = hc.level - 1,
          run_id = p_run_id,
          claimed_at = now()
      from tmp_before_hex t
      where hc.hex_col = t.hex_col and hc.hex_row = t.hex_row
        and t.owner is not null
        and not public.is_hex_ally(t.owner, t.ogid, v_user_id, v_group_id)
        and hc.level > 1;

    -- Finishing hit on a level-1 enemy hex clears it outright (goes
    -- neutral, same as the loop branch -- the attacker doesn't instantly
    -- inherit it, a later run over the now-empty hex does).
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

    select extensions.ST_Multi(extensions.ST_Union(public.hex_polygon(hex_col, hex_row)))
      into v_claim_geom
      from tmp_before_hex;
  end if;

  -- Widened from "v_interior_mode and ..." -- a path claim can neutralize a
  -- victim's hex now too, so their user_territory needs the same recompute.
  for v_affected_user in
    select v_user_id
    union
    select distinct owner from tmp_before_hex
      where owner is not null and not public.is_hex_ally(owner, ogid, v_user_id, v_group_id) and lvl = 1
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

  -- Only a claim that actually proceeds as ghost (not downgraded above)
  -- spends today's allowance. (Harmless to still record for premium users
  -- even though it's never consulted for them.)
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
