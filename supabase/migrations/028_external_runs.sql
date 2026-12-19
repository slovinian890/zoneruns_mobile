-- Apple Health / Garmin import support (Garmin sync plan, Phase 1).
--
-- Adds the columns an imported run needs (source, a de-dup key, device
-- info, the real UTC start instant, and why a claim was skipped/merged),
-- then splits claim_territory_from_run in two:
--
--   claim_territory_for_user(run_id, user_id, place_label) -- the real
--     worker. service_role only. Takes the user id as a parameter instead
--     of reading auth.uid(), so the import pipeline (which runs as
--     service_role, authenticating the caller via their JWT itself) can
--     call it directly.
--
--   claim_territory_from_run(run_id, place_label) -- unchanged signature,
--     now a thin wrapper: checks the run belongs to auth.uid(), then
--     delegates. Phone runs call this exactly as before and see no
--     behavior change.
--
-- Everything inside the worker is copied verbatim from
-- 027_fix_hex_area_latitude_bug.sql except:
--   * ownership is checked against p_user_id instead of auth.uid()
--   * "one claim per day" compares the RUN's run_date, not current_date,
--     so a watch run synced days late still only competes for its own
--     day (phone runs are claimed the same moment they're saved, so
--     their run_date IS current_date -- no behavior change there)
--   * a run started more than 7 days ago never claims (phone runs set
--     started_at = now() when saved, so this can never trip for them)
--
-- find_overlapping_run() and has_claimed_on() are small new helpers the
-- import pipeline and the review UI need; see supabase/functions/_shared/
-- importRun.ts for how they're used.

alter table public.runs
  add column if not exists source text not null default 'phone',
  add column if not exists external_id text,
  add column if not exists device_name text,
  add column if not exists started_at timestamptz,
  add column if not exists claim_skipped_reason text,
  add column if not exists duplicate_of uuid references public.runs(id) on delete set null;

alter table public.runs
  add constraint runs_source_check check (source in ('phone', 'garmin', 'fit_import', 'apple_health'));

-- One row per (user, source, external_id) -- re-uploading the same watch
-- workout UUID (or future Garmin activity id) must hit the same run row.
-- NULL external_id (every phone run) is never constrained by this.
create unique index runs_user_source_external_id_key
  on public.runs (user_id, source, external_id)
  where external_id is not null;

create index runs_user_started_at_idx
  on public.runs (user_id, started_at)
  where started_at is not null;

-- ── claim_territory_for_user: the real worker, service_role only ──────────
create or replace function public.claim_territory_for_user(p_run_id uuid, p_user_id uuid, p_place_label text default null)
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
  v_run_date date;
  v_started_at timestamptz;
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

  select user_id, route_data, is_ghost, run_time, run_date, started_at
    into v_user_id, v_route, v_is_ghost, v_run_time, v_run_date, v_started_at
    from public.runs where id = p_run_id;

  if v_user_id is null then
    return jsonb_build_object('success', false, 'reason', 'run_not_found');
  end if;

  -- CHANGED: checked against the caller-supplied user id, not auth.uid() --
  -- this function runs as service_role; claim_territory_from_run (below)
  -- is what checks auth.uid() for the phone/app-authenticated path.
  if v_user_id <> p_user_id then
    return jsonb_build_object('success', false, 'reason', 'not_owner');
  end if;

  -- NEW: a run synced long after it happened never claims. Phone runs
  -- always have started_at set to "now" at save time, so this never
  -- triggers for them.
  if v_started_at is not null and v_started_at < now() - interval '7 days' then
    return jsonb_build_object('success', false, 'reason', 'too_old');
  end if;

  v_is_night := coalesce(v_run_time >= time '21:00' or v_run_time < time '06:00', false);
  v_new_hex_level := case when v_is_night then 3 else 2 end;
  v_new_hex_start_level := case when v_is_night then 2 else 1 end;

  -- CHANGED: "one claim per day" now keys off the RUN's own run_date
  -- (the day it was actually run), not the server's current_date -- so a
  -- watch run synced days later still only competes against claims made
  -- for ITS day. For a phone run, run_date IS today at claim time (it's
  -- claimed in the same request it's saved in), so this is identical to
  -- the old current_date check in every phone-run case.
  if exists (
    select 1 from public.territory_claims tc
    join public.runs r on r.id = tc.run_id
    where tc.user_id = v_user_id and r.run_date = v_run_date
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

-- ── claim_territory_from_run: unchanged signature, now a thin wrapper ─────
create or replace function public.claim_territory_from_run(p_run_id uuid, p_place_label text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'extensions'
as $function$
declare
  v_owner uuid;
begin
  select user_id into v_owner from public.runs where id = p_run_id;

  if v_owner is null then
    return jsonb_build_object('success', false, 'reason', 'run_not_found');
  end if;

  if v_owner <> auth.uid() then
    return jsonb_build_object('success', false, 'reason', 'not_owner');
  end if;

  return public.claim_territory_for_user(p_run_id, auth.uid(), p_place_label);
end;
$function$;

-- ── find_overlapping_run: the >50% time-window overlap guard ──────────────
-- Used by importRun.ts before inserting an external run. Only ever
-- compares against runs that have started_at set (every row going
-- forward, phone included -- see services/runsService.ts) and skips any
-- run that's itself already flagged as a duplicate, so overlap doesn't
-- chain through a prior merge.
create or replace function public.find_overlapping_run(
  p_user_id uuid,
  p_started_at timestamptz,
  p_duration_sec integer
) returns uuid
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
declare
  v_new_end timestamptz := p_started_at + make_interval(secs => p_duration_sec);
  v_match_id uuid;
begin
  select r.id into v_match_id
  from public.runs r,
  lateral (
    select
      r.started_at as existing_start,
      r.started_at + coalesce(r.duration, interval '0') as existing_end
  ) w,
  lateral (
    select
      greatest(w.existing_start, p_started_at) as ov_start,
      least(w.existing_end, v_new_end) as ov_end
  ) o
  where r.user_id = p_user_id
    and r.started_at is not null
    and r.duplicate_of is null
    and o.ov_end > o.ov_start
    and extract(epoch from (o.ov_end - o.ov_start)) >
        0.5 * least(extract(epoch from (w.existing_end - w.existing_start)), p_duration_sec::numeric)
  order by (o.ov_end - o.ov_start) desc
  limit 1;

  return v_match_id;
end;
$function$;

-- ── has_claimed_on: lets the client disable "Count for territory" with
-- "Already claimed today" instead of guessing from stale local state ──────
create or replace function public.has_claimed_on(p_date date)
 returns boolean
 language sql
 stable
 security invoker
 set search_path to 'public'
as $function$
  select exists (
    select 1
    from public.territory_claims tc
    join public.runs r on r.id = tc.run_id
    where tc.user_id = auth.uid()
      and r.run_date = p_date
  );
$function$;

-- ── Grants ──────────────────────────────────────────────────────────────
-- New functions default to PUBLIC EXECUTE in Postgres -- lock each one
-- down explicitly rather than relying on that default ever going away.
revoke all on function public.claim_territory_for_user(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_territory_for_user(uuid, uuid, text) to service_role;

-- claim_territory_from_run is being replaced in place (same name+args), so
-- its existing ACL (authenticated + service_role, no PUBLIC) should carry
-- over automatically -- re-asserted explicitly anyway so this migration
-- doesn't depend on that.
revoke all on function public.claim_territory_from_run(uuid, text) from public, anon;
grant execute on function public.claim_territory_from_run(uuid, text) to authenticated, service_role;

revoke all on function public.find_overlapping_run(uuid, timestamptz, integer) from public, anon, authenticated;
grant execute on function public.find_overlapping_run(uuid, timestamptz, integer) to service_role;

revoke all on function public.has_claimed_on(date) from public, anon;
grant execute on function public.has_claimed_on(date) to authenticated;
