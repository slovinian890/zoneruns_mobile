-- Competitive can be switched off again, for 24 hours after the run.
--
-- Switching it on takes tiles, wears rivals' tiles down and pays out bounties
-- right away. So the claim now writes down how its tiles were before, and
-- undo_competitive_run() puts them back: tiles, bounties, coins, alerts, the
-- ghost run and the day's competitive run.
--
-- It's all or nothing. Once anyone has changed one of those tiles (another run,
-- a fortify, a new bounty) there is no "before" to go back to, and it stays on.
-- Runs switched on before this migration can't be switched off either.

create table public.competitive_undo (
  run_id uuid primary key references public.runs(id) on delete cascade,
  -- Every tile the run touched: [[col, row], ...].
  cells jsonb not null,
  claims_before jsonb not null,
  bounties_before jsonb not null,
  ghost_date_before date,
  -- What tile_state() said right after the claim.
  state_after jsonb,
  created_at timestamptz not null default now()
);
create index idx_competitive_undo_created_at on public.competitive_undo using btree (created_at);
-- No policies: only the functions below use it.
alter table public.competitive_undo enable row level security;
revoke all on public.competitive_undo from public, anon, authenticated;

-- Who holds these tiles and which bounties are on them. The team isn't in it: its runner may change that.
create function public.tile_state(p_cells jsonb)
returns jsonb
language sql
stable
set search_path to 'public'
as $$
  select jsonb_build_object(
    'tiles', (
      select coalesce(jsonb_agg(jsonb_build_array(hc.hex_col, hc.hex_row, hc.user_id, hc.level, hc.max_level, hc.run_id)
        order by hc.hex_col, hc.hex_row), '[]'::jsonb)
      from jsonb_array_elements(p_cells) cell
      join public.hex_claims hc on hc.hex_col = (cell->>0)::int and hc.hex_row = (cell->>1)::int),
    'bounties', (
      select coalesce(jsonb_agg(jsonb_build_array(hb.id, hb.amount) order by hb.id), '[]'::jsonb)
      from jsonb_array_elements(p_cells) cell
      join public.hex_bounties hb on hb.hex_col = (cell->>0)::int and hb.hex_row = (cell->>1)::int));
$$;

-- Called by both claim functions once they know their tiles, before they change any.
create function public.remember_tiles_before(p_run_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  delete from public.competitive_undo where created_at < now() - interval '2 days';

  insert into public.competitive_undo (run_id, cells, claims_before, bounties_before, ghost_date_before)
  select p_run_id,
    coalesce((select jsonb_agg(jsonb_build_array(t.hex_col, t.hex_row)) from tmp_before_hex t), '[]'::jsonb),
    coalesce((select jsonb_agg(to_jsonb(hc)) from tmp_before_hex t
      join public.hex_claims hc on hc.hex_col = t.hex_col and hc.hex_row = t.hex_row), '[]'::jsonb),
    coalesce((select jsonb_agg(to_jsonb(hb)) from tmp_before_hex t
      join public.hex_bounties hb on hb.hex_col = t.hex_col and hb.hex_row = t.hex_row), '[]'::jsonb),
    (select s.last_ghost_run_date from public.runs r join public.user_stats s on s.user_id = r.user_id where r.id = p_run_id);
exception when others then
  -- Then this run just can't be switched off. Never let it stop a claim.
  raise warning 'remember_tiles_before(%): %', p_run_id, sqlerrm;
end;
$$;

create function public.remember_tiles_after()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.competitive_undo set state_after = public.tile_state(cells) where run_id = new.run_id;
  return null;
exception when others then
  raise warning 'remember_tiles_after(%): %', new.run_id, sqlerrm;
  return null;
end;
$$;

create trigger trg_remember_tiles_after
after insert on public.territory_claims
for each row execute function public.remember_tiles_after();

create function public.undo_competitive_run(p_run_id uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'extensions'
as $$
declare
  v_user_id uuid := auth.uid();
  v_run record;
  v_claimed_at timestamptz;
  v_undo public.competitive_undo%rowtype;
  v_bounty int;
  v_runner uuid;
  v_geom extensions.geometry;
begin
  select coalesce(started_at, created_at) as ran_at, is_ghost into v_run
    from public.runs where id = p_run_id and user_id = v_user_id;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'run_not_found');
  end if;

  -- The same lock as switching on, so a double tap can't do both at once.
  perform pg_advisory_xact_lock(hashtextextended('competitive_run:' || v_user_id::text, 0));

  select created_at into v_claimed_at from public.territory_claims where run_id = p_run_id;
  if not found then
    return jsonb_build_object('success', true);
  end if;
  if v_run.ran_at < now() - interval '24 hours' then
    return jsonb_build_object('success', false, 'reason', 'too_old');
  end if;

  select * into v_undo from public.competitive_undo where run_id = p_run_id;
  if not found or v_undo.state_after is null then
    return jsonb_build_object('success', false, 'reason', 'not_remembered');
  end if;

  perform 1 from public.hex_claims hc
    join jsonb_array_elements(v_undo.cells) cell on hc.hex_col = (cell->>0)::int and hc.hex_row = (cell->>1)::int
    order by hc.hex_col, hc.hex_row
    for update of hc;
  if public.tile_state(v_undo.cells) is distinct from v_undo.state_after then
    return jsonb_build_object('success', false, 'reason', 'tiles_changed');
  end if;

  -- Bounties it was paid go back on the tiles, so the coins have to come back too.
  select coalesce(sum(amount), 0) into v_bounty
    from public.coin_transactions where run_id = p_run_id and kind = 'bounty_payout';
  if v_bounty > 0 then
    update public.user_stats set coins = coins - v_bounty where user_id = v_user_id and coins >= v_bounty;
    if not found then
      return jsonb_build_object('success', false, 'reason', 'bounty_spent', 'coins', v_bounty);
    end if;
    delete from public.coin_transactions where run_id = p_run_id and kind = 'bounty_payout';
  end if;

  -- Every tile it touched, also one it only kept from fading (053). They're all still as the run left them, see above.
  delete from public.hex_claims hc
    using jsonb_array_elements(v_undo.cells) cell
    where hc.hex_col = (cell->>0)::int and hc.hex_row = (cell->>1)::int;
  -- Whole rows, so the days a tile had left (053) come back too. Whatever was deleted
  -- meanwhile (a run, a group, a runner) can't be pointed at anymore.
  insert into public.hex_claims
  select tile.*
  from jsonb_array_elements(v_undo.claims_before) old
  join public.profiles p on p.id = (old->>'user_id')::uuid
  cross join lateral jsonb_populate_record(null::public.hex_claims,
    jsonb_build_object('kept_at', now()) || old || jsonb_build_object(
      'run_id', (select r.id from public.runs r where r.id = (old->>'run_id')::uuid),
      'owner_group_id', (select g.id from public.groups g where g.id = (old->>'owner_group_id')::uuid))) tile;

  insert into public.hex_bounties (id, hex_col, hex_row, placer_id, target_user_id, amount, created_at, target_group_id)
  select old.id, old.hex_col, old.hex_row, old.placer_id,
    (select t.id from public.profiles t where t.id = old.target_user_id),
    old.amount, old.created_at,
    (select g.id from public.groups g where g.id = old.target_group_id)
  from jsonb_populate_recordset(null::public.hex_bounties, v_undo.bounties_before) old
  join public.profiles p on p.id = old.placer_id
  where not exists (select 1 from public.hex_bounties hb where hb.id = old.id);

  -- Both were stamped with the time of the claim.
  delete from public.hex_flip_events f
    using jsonb_array_elements(v_undo.cells) cell
    where f.hex_col = (cell->>0)::int and f.hex_row = (cell->>1)::int and f.flipped_at = v_claimed_at;

  if v_run.is_ghost then
    update public.user_stats set last_ghost_run_date = v_undo.ghost_date_before
      where user_id = v_user_id and last_ghost_run_date = v_claimed_at::date;
  end if;

  delete from public.attack_notifications where run_id = p_run_id;
  delete from public.territory_claims where run_id = p_run_id;
  delete from public.competitive_runs where run_id = p_run_id;
  delete from public.competitive_undo where run_id = p_run_id;

  for v_runner in
    select v_user_id
    union
    select p.id from jsonb_array_elements(v_undo.claims_before) old
      join public.profiles p on p.id = (old->>'user_id')::uuid
  loop
    select extensions.ST_Multi(extensions.ST_Union(public.hex_polygon(hex_col, hex_row))) into v_geom
      from public.hex_claims where user_id = v_runner;
    if v_geom is null then
      delete from public.user_territory where user_id = v_runner;
    else
      insert into public.user_territory (user_id, geom, area_m2, color, updated_at)
      values (v_runner, v_geom, extensions.ST_Area(v_geom::extensions.geography),
        coalesce((select trail_color from public.profiles where id = v_runner), '#5B7EA4'), now())
      on conflict (user_id) do update
        set geom = excluded.geom, area_m2 = excluded.area_m2, updated_at = now();
    end if;
  end loop;

  return jsonb_build_object('success', true);
end;
$$;

revoke execute on function
  public.tile_state(jsonb),
  public.remember_tiles_before(uuid),
  public.remember_tiles_after()
from public, anon, authenticated, service_role;
revoke execute on function public.undo_competitive_run(uuid) from public, anon;
grant execute on function public.undo_competitive_run(uuid) to authenticated;

-- Patched in place (see 035 for why). Fails loudly if a function isn't what it expects.
do $patch$
declare
  v_fn regprocedure;
  v_def text;
  v_anchor constant text := '  -- Personal tiles of anyone running for this group join it before the run is scored.';
begin
  foreach v_fn in array array[
    'public.claim_territory_from_run(uuid, text)'::regprocedure,
    'public.claim_territory_for_user(uuid, uuid, text)'::regprocedure
  ] loop
    v_def := replace(pg_get_functiondef(v_fn), E'\r\n', E'\n');
    if (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 then
      raise exception 'Cannot patch %: the expected code was not found exactly once', v_fn;
    end if;
    execute replace(v_def, v_anchor, E'  perform public.remember_tiles_before(p_run_id);\n\n' || v_anchor);
  end loop;
end;
$patch$;
