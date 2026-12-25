-- "Under attack" alerts for every competitive run that takes or weakens
-- someone's tiles, sent by the database itself.
--
-- Until now only a lost tile counted, and the push was sent by the attacker's
-- app, so it never went out when they closed the app right after switching the
-- run to Competitive. Now the claim writes one alert per runner it hit and wakes
-- send-push, for phone runs and watch runs alike.
--
--  * attack_alerts is what the app shows and what is pushed. attack_notifications
--    stays the record of lost tiles that the scores and older versions of the app
--    use. A row for a tile that was only weakened would read as a lost one there.
--  * Ghost runs still alert nobody.
--  * Switching a run off again (051) removes its alerts with its claim.
--
-- Needs 052. Independent of 050, 051 and 053: it can be applied before or after them.

create table public.attack_alerts (
  id uuid primary key default gen_random_uuid(),
  claim_id uuid not null references public.territory_claims(id) on delete cascade,
  run_id uuid not null references public.runs(id) on delete cascade,
  victim_id uuid not null references public.profiles(id) on delete cascade,
  attacker_id uuid not null references public.profiles(id) on delete cascade,
  attacker_name text not null,
  tiles_taken integer not null default 0,
  tiles_weakened integer not null default 0,
  place_label text,
  read_at timestamptz,
  -- When send-push picked it up.
  pushed_at timestamptz,
  created_at timestamptz not null default now(),
  check (victim_id <> attacker_id),
  check (tiles_taken + tiles_weakened > 0)
);

create index idx_attack_alerts_victim on public.attack_alerts (victim_id, created_at desc);
create index idx_attack_alerts_claim on public.attack_alerts (claim_id);
create index idx_attack_alerts_run on public.attack_alerts (run_id);
create index idx_attack_alerts_attacker on public.attack_alerts (attacker_id);
create index idx_attack_alerts_waiting on public.attack_alerts (created_at) where pushed_at is null;

alter table public.attack_alerts enable row level security;
revoke all on public.attack_alerts from public, anon, authenticated;
grant select, update (read_at) on public.attack_alerts to authenticated;

create policy "Runners see attacks on themselves" on public.attack_alerts
  for select to authenticated using (victim_id = (select auth.uid()));
create policy "Runners mark attacks on themselves read" on public.attack_alerts
  for update to authenticated using (victim_id = (select auth.uid())) with check (victim_id = (select auth.uid()));

alter publication supabase_realtime add table public.attack_alerts;

-- Called by both claim functions as their last step.
create function public.alert_attack_victims(p_run_id uuid, p_place_label text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  with claim as (
    select c.id, c.user_id, coalesce(nullif(trim(p.display_name), ''), p.username, 'Someone') as attacker_name
    from public.territory_claims c
    join public.profiles p on p.id = c.user_id
    where c.run_id = p_run_id
  ),
  taken as (
    select an.victim_id, sum(an.zones_lost)::int as tiles
    from public.attack_notifications an
    where an.run_id = p_run_id
    group by an.victim_id
  ),
  -- A weakened tile keeps its owner but carries the id of the run that hit it.
  weakened as (
    select hc.user_id as victim_id, count(*)::int as tiles
    from public.hex_claims hc
    join claim on hc.user_id <> claim.user_id
    where hc.run_id = p_run_id
    group by hc.user_id
  )
  insert into public.attack_alerts
    (claim_id, run_id, victim_id, attacker_id, attacker_name, tiles_taken, tiles_weakened, place_label)
  select claim.id, p_run_id, hit.victim_id, claim.user_id, claim.attacker_name, hit.taken, hit.weakened, p_place_label
  from claim
  cross join (
    select coalesce(taken.victim_id, weakened.victim_id) as victim_id,
      coalesce(taken.tiles, 0) as taken, coalesce(weakened.tiles, 0) as weakened
    from taken full join weakened on weakened.victim_id = taken.victim_id
  ) hit;

  if not found then
    return;
  end if;

  -- Goes out after the transaction commits. Its own block: the app can still
  -- show the alert when the push can't be sent.
  begin
    perform net.http_post(
      url := 'https://hmbbggdiuocbbmwohroq.supabase.co/functions/v1/send-push',
      body := '{}'::jsonb
    );
  exception when others then
    raise warning 'alert_attack_victims(%): push failed: %', p_run_id, sqlerrm;
  end;
exception when others then
  -- An alert must never stop the claim itself.
  raise warning 'alert_attack_victims(%): %', p_run_id, sqlerrm;
end;
$$;

-- Collected by send-push. Hands out each alert once, even when two calls run at
-- the same time. Alerts that waited longer than 10 minutes are left to the app.
create function public.claim_attack_pushes(p_limit integer default 100)
returns table (
  run_id uuid,
  attacker_id uuid,
  attacker_name text,
  tiles_taken integer,
  tiles_weakened integer,
  place_label text,
  tokens text[]
)
language sql
security definer
set search_path = ''
as $$
  with picked as (
    select a.id from public.attack_alerts a
    where a.pushed_at is null and a.created_at > now() - interval '10 minutes'
    order by a.created_at
    limit p_limit
    for update skip locked
  ),
  claimed as (
    update public.attack_alerts a set pushed_at = now()
    from picked where a.id = picked.id
    returning a.*
  )
  select c.run_id, c.attacker_id, c.attacker_name, c.tiles_taken, c.tiles_weakened, c.place_label,
    array(select t.token from public.push_tokens t where t.user_id = c.victim_id and t.attacks)
  from claimed c
  order by c.created_at;
$$;

revoke execute on function
  public.alert_attack_victims(uuid, text),
  public.claim_attack_pushes(integer)
from public, anon, authenticated, service_role;
grant execute on function public.claim_attack_pushes(integer) to service_role;

-- Patched in place (see 035 for why). Fails loudly, changing nothing, if a
-- function isn't what it expects.
do $patch$
declare
  v_fn regprocedure;
  v_def text;
  v_anchor constant text :=
$old$  return jsonb_build_object(
    'success', true,
$old$;
  v_alert constant text :=
$new$  if not v_is_ghost then
    perform public.alert_attack_victims(p_run_id, p_place_label);
  end if;

$new$;
begin
  foreach v_fn in array array[
    'public.claim_territory_from_run(uuid, text)'::regprocedure,
    'public.claim_territory_for_user(uuid, uuid, text)'::regprocedure
  ] loop
    v_def := replace(pg_get_functiondef(v_fn), E'\r\n', E'\n');
    if length(v_def) - length(replace(v_def, v_anchor, '')) <> length(v_anchor) then
      raise exception 'Cannot patch %: the expected code was not found exactly once', v_fn;
    end if;
    execute replace(v_def, v_anchor, v_alert || v_anchor);
  end loop;
end;
$patch$;
