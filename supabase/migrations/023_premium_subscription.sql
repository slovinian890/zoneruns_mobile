-- Premium subscription: the DB-side half of a freemium tier. No payment
-- processor is wired up yet (that'll be RevenueCat, via a service-role
-- webhook later) -- this migration just adds the entitlement flag and the
-- three features gated behind it, in a way that's safe even before billing
-- exists:
--
--   1. Unlimited Ghost Run (normally 1/day -- see 019_ghost_run_daily_limit.sql)
--   2. Premium hex skins (rainbow/gold/sparkle flair on your own hex tiles,
--      vs. the free default solid trail color)
--   3. Bigger clans (40-member cap instead of 20 -- was a flat 30 for
--      everyone, see 006_groups.sql)
--
-- Until RevenueCat is wired up, grant yourself premium for testing with:
--   update public.profiles set is_premium = true where id = '<your-uuid>';
-- (run as the `postgres` role in the SQL editor -- see protect_premium_columns
-- below for why that works but the app's own profiles-update path can't.)

-- ── profiles: the entitlement flag + the one cosmetic it unlocks ──────────
alter table public.profiles add column if not exists is_premium boolean not null default false;
alter table public.profiles add column if not exists premium_hex_skin text not null default 'solid'
  check (premium_hex_skin in ('solid', 'rainbow', 'gold', 'sparkle'));

-- profiles already has a wide-open "update own row" policy (auth.uid() = id,
-- no column restriction -- see scheme.sql) which is exactly what lets a user
-- change their own trail_color/bio/etc. Without this trigger, that same
-- policy would let anyone grant themselves premium with a plain
-- `.update({is_premium: true})` call. RLS has no column-level concept, so
-- this is enforced here instead: any UPDATE arriving through the
-- authenticated/anon PostgREST roles (i.e. the app itself) has is_premium
-- silently pinned back to its old value. A service-role webhook (the future
-- RevenueCat integration) and the `postgres` role (manual testing via the
-- SQL editor) are both unaffected -- neither runs as authenticated/anon.
create or replace function public.protect_premium_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(current_setting('role', true), '');
begin
  if v_role in ('authenticated', 'anon') and new.is_premium is distinct from old.is_premium then
    new.is_premium := old.is_premium;
  end if;

  -- Keeps the invariant true no matter who writes the row: a non-premium
  -- profile can never carry a non-default skin (e.g. premium lapsing
  -- silently reverts it next update).
  if not new.is_premium then
    new.premium_hex_skin := 'solid';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_premium_columns on public.profiles;
create trigger trg_protect_premium_columns
before update on public.profiles
for each row execute function public.protect_premium_columns();

revoke execute on function public.protect_premium_columns() from public, anon, authenticated, service_role;

-- ── groups: cap was a flat 30 for everyone -- now 20 free / 40 premium ───
-- Fixed at creation time from the creator's premium status at that moment
-- (not re-evaluated later -- upgrading after the fact doesn't retroactively
-- grow an existing clan).
alter table public.groups add column if not exists member_limit int not null default 20;

create or replace function public.create_group(
  p_name text, p_description text default null, p_color text default '#2196F3', p_is_public boolean default true
)
returns public.groups
language plpgsql
security definer
set search_path = public
as $$
declare
  v_group public.groups;
  v_is_premium boolean;
  v_limit int;
begin
  select is_premium into v_is_premium from public.profiles where id = auth.uid();
  v_limit := case when coalesce(v_is_premium, false) then 40 else 20 end;

  insert into public.groups (name, description, color, is_public, created_by, member_limit)
  values (p_name, p_description, p_color, p_is_public, auth.uid(), v_limit)
  returning * into v_group;

  insert into public.group_members (group_id, user_id, role)
  values (v_group.id, auth.uid(), 'owner');

  return v_group;
end;
$$;

-- Same atomic conditional-UPDATE shape as before (006_groups.sql) -- just
-- reads the cap from the group itself instead of a hardcoded 30.
create or replace function public.enforce_group_member_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cap int;
begin
  select member_limit into v_cap from public.groups where id = new.group_id;

  update public.groups set member_count = member_count + 1
  where id = new.group_id and member_count < coalesce(v_cap, 20);
  if not found then
    raise exception 'This group is full (max % members)', coalesce(v_cap, 20);
  end if;
  return new;
end;
$$;

-- ── hex_flip_events: lightweight history for the premium "hot zones" heat
-- map -- one row per hex every time a run damages a hex it doesn't own/ally
-- (weakened a level, or fully neutralized/stolen). Not exposed directly to
-- clients -- only read through get_hex_heat_in_bounds below.
create table if not exists public.hex_flip_events (
  id bigint generated always as identity primary key,
  hex_col int not null,
  hex_row int not null,
  flipped_at timestamptz not null default now()
);

create index if not exists idx_hex_flip_events_lookup on public.hex_flip_events(hex_col, hex_row, flipped_at);
create index if not exists idx_hex_flip_events_flipped_at on public.hex_flip_events(flipped_at);

alter table public.hex_flip_events enable row level security;
-- Deliberately no policies -- every access goes through SECURITY DEFINER
-- functions (claim_territory_from_run writes it, get_hex_heat_in_bounds
-- reads it), so default-deny for direct table access is correct here.

-- ── claim_territory_from_run: premium ghost-run bypass + flip logging ────
-- Same body as 020_night_run_bonus.sql, plus:
--   (a) premium users' Ghost Run never downgrades -- the once-a-day check
--       is skipped entirely instead of being consulted and possibly tripped.
--   (b) every hex this run damaged (weakened or neutralized -- i.e. owned by
--       someone who isn't an ally) logs a hex_flip_events row, which is what
--       the premium heat map in get_hex_heat_in_bounds aggregates.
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
  v_coords jsonb;
  v_n int;
  v_first extensions.geometry;
  v_last extensions.geometry;
  v_close_dist_m numeric;
  v_ring extensions.geometry;
  v_polygon extensions.geometry;
  v_poly3857 extensions.geometry;
  v_area_m2 numeric;
  v_color text;
  v_hex_sz double precision := public.hex_size_m();
  v_hex_area_m2 numeric := extensions.ST_Area(public.hex_polygon(0, 0)::extensions.geography);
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

  select user_id, route_data, is_ghost, run_time into v_user_id, v_route, v_is_ghost, v_run_time from public.runs where id = p_run_id;

  if v_user_id is null then
    return jsonb_build_object('success', false, 'reason', 'run_not_found');
  end if;

  if v_user_id <> auth.uid() then
    return jsonb_build_object('success', false, 'reason', 'not_owner');
  end if;

  v_is_night := coalesce(v_run_time >= time '21:00' or v_run_time < time '06:00', false);
  v_new_hex_level := case when v_is_night then 3 else 2 end;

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

  if v_close_dist_m > close_threshold_m then
    return jsonb_build_object('success', false, 'reason', 'loop_not_closed', 'gap_m', round(v_close_dist_m::numeric, 1));
  end if;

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

  if v_polygon is null or extensions.ST_IsEmpty(v_polygon) then
    return jsonb_build_object('success', false, 'reason', 'invalid_polygon');
  end if;

  v_area_m2 := extensions.ST_Area(v_polygon::extensions.geography);

  if v_area_m2 < min_area_m2 then
    return jsonb_build_object('success', false, 'reason', 'area_too_small', 'area_m2', round(v_area_m2::numeric, 1));
  end if;

  select trail_color, username, display_name, active_group_id into v_color, v_username, v_display_name, v_group_id
  from public.profiles where id = v_user_id;
  v_color := coalesce(v_color, '#5B7EA4');

  v_poly3857 := extensions.ST_Transform(v_polygon, 3857);

  create temporary table tmp_before_hex (
    hex_col int, hex_row int, owner uuid, ogid uuid, lvl smallint
  ) on commit drop;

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

  insert into public.hex_claims (hex_col, hex_row, user_id, run_id, level, max_level, owner_group_id, claimed_at)
  select hex_col, hex_row, v_user_id, p_run_id, v_new_hex_level, v_new_hex_level, v_group_id, now()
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

  for v_affected_user in
    select v_user_id
    union
    select distinct owner from tmp_before_hex where owner is not null and not public.is_hex_ally(owner, ogid, v_user_id, v_group_id) and lvl = 1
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
  values (v_user_id, p_run_id, v_polygon, round((v_gained_hexes * v_hex_area_m2)::numeric, 1), v_stolen);

  return jsonb_build_object(
    'success', true,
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

revoke all on function public.claim_territory_from_run(uuid, text) from public;
revoke all on function public.claim_territory_from_run(uuid, text) from anon;
grant execute on function public.claim_territory_from_run(uuid, text) to authenticated;

-- ── get_hexes_in_bounds: expose each hex owner's premium skin choice ─────
drop function if exists public.get_hexes_in_bounds(double precision, double precision, double precision, double precision);

create or replace function public.get_hexes_in_bounds(min_lat double precision, min_lng double precision, max_lat double precision, max_lng double precision)
 returns table(hex_col integer, hex_row integer, user_id uuid, username text, trail_color text, hex_skin text, level smallint, max_level smallint, bounty_total bigint, my_bounty bigint, owner_group_id uuid, group_name text, group_color text, geojson text)
 language sql
 stable
 set search_path to 'public', 'extensions'
as $function$
  with sz as (
    select public.hex_size_m() as size
  ),
  corners as (
    select
      extensions.ST_X(extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_MakePoint(min_lng, min_lat), 4326), 3857)) as min_x,
      extensions.ST_Y(extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_MakePoint(min_lng, min_lat), 4326), 3857)) as min_y,
      extensions.ST_X(extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_MakePoint(max_lng, max_lat), 4326), 3857)) as max_x,
      extensions.ST_Y(extensions.ST_Transform(extensions.ST_SetSRID(extensions.ST_MakePoint(max_lng, max_lat), 4326), 3857)) as max_y
  ),
  col_range as (
    select
      floor(c.min_x / (1.5 * sz.size))::int - 1 as col_min,
      ceil(c.max_x / (1.5 * sz.size))::int + 1 as col_max
    from corners c, sz
  ),
  cols as (
    select generate_series(col_min, least(col_max, col_min + 200)) as col from col_range
  ),
  cells as (
    select cols.col, gs.h_row
    from cols, corners c, sz,
    lateral generate_series(
      floor(least(c.min_y / (sz.size * sqrt(3.0)) - cols.col / 2.0, c.max_y / (sz.size * sqrt(3.0)) - cols.col / 2.0))::int - 1,
      ceil(greatest(c.min_y / (sz.size * sqrt(3.0)) - cols.col / 2.0, c.max_y / (sz.size * sqrt(3.0)) - cols.col / 2.0))::int + 1
    ) as gs(h_row)
  )
  select
    cells.col, cells.h_row,
    hc.user_id, p.username, p.trail_color, p.premium_hex_skin, hc.level, hc.max_level,
    coalesce((select sum(hb.amount) from public.hex_bounties hb where hb.hex_col = cells.col and hb.hex_row = cells.h_row), 0),
    coalesce((select sum(hb.amount) from public.hex_bounties hb where hb.hex_col = cells.col and hb.hex_row = cells.h_row and hb.placer_id = auth.uid()), 0),
    hc.owner_group_id, g.name, g.color,
    extensions.ST_AsGeoJSON(public.hex_polygon(cells.col, cells.h_row))
  from cells
  left join public.hex_claims hc on hc.hex_col = cells.col and hc.hex_row = cells.h_row
  left join public.profiles p on p.id = hc.user_id
  left join public.groups g on g.id = hc.owner_group_id
  limit 4000;
$function$;

grant execute on function public.get_hexes_in_bounds(double precision, double precision, double precision, double precision) to authenticated;
revoke execute on function public.get_hexes_in_bounds(double precision, double precision, double precision, double precision) from public, anon;

-- ── get_hex_heat_in_bounds: premium-only "hot zones" overlay ─────────────
-- Currently-claimed hexes in view, each with how many times it's been
-- weakened/stolen in the last p_hours (default 24). Non-premium callers get
-- an empty result rather than an error, same spirit as a feature that's
-- just not there for them. security definer so it can read hex_flip_events
-- despite that table having no RLS policies of its own.
create or replace function public.get_hex_heat_in_bounds(
  min_lat double precision, min_lng double precision, max_lat double precision, max_lng double precision, p_hours int default 24
)
returns table(hex_col integer, hex_row integer, flip_count bigint, geojson text)
language plpgsql
stable
security definer
set search_path to 'public', 'extensions'
as $function$
declare
  v_is_premium boolean;
  v_bbox extensions.geometry;
begin
  select is_premium into v_is_premium from public.profiles where id = auth.uid();
  if not coalesce(v_is_premium, false) then
    return;
  end if;

  v_bbox := extensions.ST_MakeEnvelope(min_lng, min_lat, max_lng, max_lat, 4326);

  return query
  select
    hc.hex_col, hc.hex_row,
    (select count(*) from public.hex_flip_events fe
     where fe.hex_col = hc.hex_col and fe.hex_row = hc.hex_row
       and fe.flipped_at > now() - (p_hours || ' hours')::interval) as flip_count,
    extensions.ST_AsGeoJSON(public.hex_polygon(hc.hex_col, hc.hex_row))
  from public.hex_claims hc
  where extensions.ST_Intersects(public.hex_polygon(hc.hex_col, hc.hex_row), v_bbox)
  limit 4000;
end;
$function$;

grant execute on function public.get_hex_heat_in_bounds(double precision, double precision, double precision, double precision, int) to authenticated;
revoke execute on function public.get_hex_heat_in_bounds(double precision, double precision, double precision, double precision, int) from public, anon;
