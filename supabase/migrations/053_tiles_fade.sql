-- Tiles nobody keeps up fade away.
--
-- A tile that its owner or their group hasn't run over for 10 days loses a level,
-- and then one more every day: level 4 is level 3 on day 10, level 2 on day 11.
-- At level 1 the next loss makes it nobody's. With Premium it's 20 days instead
-- of 10 (the Premium of whoever holds the tile, also for a group's tile).
--
--  * Running over it, or raising it with coins, gives it all its days back. A
--    rival who weakens it doesn't.
--  * Levels lost to time are gone: a run over a fading tile adds one level to what
--    it has by then. Level 4 that faded to 2 becomes 3, not 4. A tile that isn't
--    fading gains levels from a run the way it always did.
--  * Every tile that exists now starts at day 0, so nobody loses anything on the
--    day this goes live.
--  * A tile never loses more than one level a day, also not when Premium runs out
--    or when the job below didn't run for a while.
--  * Bounties on a tile that fades away go back to whoever placed them.
--
-- Independent of 050 to 052: it can be applied before or after them.

alter table public.hex_claims
  -- When its owner's side last ran over it or raised it.
  add column kept_at timestamptz not null default now(),
  -- When it last lost a level to time. Empty again once its owner's side ran over it or raised it.
  add column faded_at timestamptz;

-- When a tile loses its next level. The only place that knows the 10 and 20 days
-- (the app only mentions them: TILE_DAYS in services/tileClocks.ts).
create function public.tile_fades_at(
  p_kept_at timestamptz, p_faded_at timestamptz, p_is_premium boolean, p_premium_expires_at timestamptz)
returns timestamptz
language sql
stable
set search_path to 'public'
as $$
  select greatest(
    p_kept_at + case
      when p_is_premium and (p_premium_expires_at is null or p_premium_expires_at > now()) then interval '20 days'
      else interval '10 days'
    end,
    p_faded_at + interval '1 day');
$$;

-- Takes a level off every tile whose time is up. Returns how many that were.
create function public.fade_tiles()
returns integer
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_count int;
  v_owners uuid[];
  v_owner uuid;
  v_geom extensions.geometry;
begin
  with due as (
    select hc.hex_col, hc.hex_row, hc.level
    from public.hex_claims hc
    join public.profiles p on p.id = hc.user_id
    where public.tile_fades_at(hc.kept_at, hc.faded_at, p.is_premium, p.premium_expires_at) <= now()
    -- A tile that a run is taking right now can wait for the next hour.
    for update of hc skip locked
  ),
  weaker as (
    update public.hex_claims hc
      -- max_level goes down too (2 is the lowest it can be), or the next run would bring everything back.
      -- The full hour, so the time of day doesn't move a little further every day.
      set level = hc.level - 1, max_level = greatest(hc.level - 1, 2), faded_at = date_trunc('hour', now())
      from due
      where hc.hex_col = due.hex_col and hc.hex_row = due.hex_row and due.level > 1
      returning 1
  ),
  freed as (
    delete from public.hex_claims hc
      using due
      where hc.hex_col = due.hex_col and hc.hex_row = due.hex_row and due.level = 1
      returning hc.hex_col, hc.hex_row, hc.user_id
  ),
  bounties as (
    delete from public.hex_bounties hb
      using freed
      where hb.hex_col = freed.hex_col and hb.hex_row = freed.hex_row
      returning hb.placer_id, hb.amount
  ),
  refunds as (
    select placer_id, sum(amount)::int as coins from bounties group by placer_id
  ),
  paid_back as (
    update public.user_stats s set coins = s.coins + r.coins from refunds r where s.user_id = r.placer_id
  ),
  written_down as (
    insert into public.coin_transactions (user_id, run_id, amount, distance_km, kind)
    select placer_id, null, coins, 0, 'bounty_refund' from refunds
  )
  select (select count(*) from weaker) + (select count(*) from freed), (select array_agg(distinct user_id) from freed)
    into v_count, v_owners;

  -- Their total land got smaller.
  foreach v_owner in array coalesce(v_owners, '{}') loop
    select extensions.ST_Multi(extensions.ST_Union(public.hex_polygon(hex_col, hex_row))) into v_geom
      from public.hex_claims where user_id = v_owner;
    if v_geom is null then
      delete from public.user_territory where user_id = v_owner;
    else
      update public.user_territory
        set geom = v_geom, area_m2 = extensions.ST_Area(v_geom::extensions.geography), updated_at = now()
        where user_id = v_owner;
    end if;
  end loop;

  return v_count;
end;
$$;

-- For the clock on the Map tab: [[col, row, hours until it loses a level], ...] for
-- the caller's tiles and those of the group they run for. One value instead of
-- rows, because the API stops at 1000 rows.
create function public.get_tile_clocks()
returns jsonb
language sql
stable
set search_path to 'public'
as $$
  select coalesce(jsonb_agg(jsonb_build_array(hc.hex_col, hc.hex_row, greatest(0, ceil(extract(epoch from
    public.tile_fades_at(hc.kept_at, hc.faded_at, p.is_premium, p.premium_expires_at) - now()) / 3600))::int)), '[]'::jsonb)
  from public.profiles me
  -- The same rule as is_hex_ally(), written out so the indexes on both columns are used.
  join public.hex_claims hc on hc.user_id = me.id or hc.owner_group_id = me.active_group_id
  join public.profiles p on p.id = hc.user_id
  where me.id = (select auth.uid());
$$;

-- New functions are open to everyone by default.
revoke execute on function
  public.fade_tiles(),
  public.tile_fades_at(timestamptz, timestamptz, boolean, timestamptz),
  public.get_tile_clocks()
from public, anon, authenticated, service_role;
grant execute on function
  public.tile_fades_at(timestamptz, timestamptz, boolean, timestamptz),
  public.get_tile_clocks()
to authenticated;

-- ── Running over a tile or raising it, patched in place (see 035 for why) ──
-- Fails loudly, changing nothing, if a function isn't what it expects.
do $patch$
declare
  v_patch record;
  v_def text;
  -- Right after the claim changed the tiles, before anyone's land is counted again.
  v_after_claim constant text :=
$old$  for v_affected_user in
    select v_user_id
    union
$old$;
  -- Whatever the claim made of a fading tile (nothing, its max_level or one more), it's one level up from before.
  v_one_level_up constant text :=
$new$update public.hex_claims hc
    set level = least(t.lvl + 1, 10), max_level = least(t.lvl + 1, 10), faded_at = null
    from tmp_before_hex t
    where hc.hex_col = t.hex_col and hc.hex_row = t.hex_row and hc.faded_at is not null
      and public.is_hex_ally(t.owner, t.ogid, v_user_id, v_group_id)$new$;
  v_new_days constant text :=
$new$  -- Running over your side's tiles gives them all their days back.
  update public.hex_claims hc
    set kept_at = now()
    from tmp_before_hex t
    where hc.hex_col = t.hex_col and hc.hex_row = t.hex_row
      and public.is_hex_ally(t.owner, t.ogid, v_user_id, v_group_id);

$new$;
  v_comment constant text := E'  -- A tile of your side that was fading goes one level up from what was left of it.\n';
begin
  for v_patch in
    select * from (values
      -- The phone also tells its runner how many tiles went up. Without a loop these are already counted.
      ('public.claim_territory_from_run(uuid, text)'::regprocedure, v_after_claim,
        v_comment || E'  with risen as (\n  ' || v_one_level_up || E'\n    returning 1\n  )\n'
        || E'  select greatest(v_leveled_hexes, count(*)) into v_leveled_hexes from risen;\n\n' || v_new_days || v_after_claim),
      ('public.claim_territory_for_user(uuid, uuid, text)'::regprocedure, v_after_claim,
        v_comment || '  ' || v_one_level_up || E';\n\n' || v_new_days || v_after_claim),
      ('public.fortify_hex(integer, integer)'::regprocedure,
$old$set max_level = v_max + 1, level = v_max + 1
$old$,
$new$set max_level = v_max + 1, level = v_max + 1, kept_at = now(), faded_at = null
$new$)
    ) as t(fn, old_code, new_code)
  loop
    v_def := replace(pg_get_functiondef(v_patch.fn), E'\r\n', E'\n');

    if length(v_def) - length(replace(v_def, v_patch.old_code, '')) <> length(v_patch.old_code) then
      raise exception 'Cannot patch %: the expected code was not found exactly once', v_patch.fn;
    end if;

    execute replace(v_def, v_patch.old_code, v_patch.new_code);
  end loop;
end;
$patch$;

-- ── Every hour ──
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

select cron.schedule('fade-tiles', '7 * * * *', 'select public.fade_tiles()');
