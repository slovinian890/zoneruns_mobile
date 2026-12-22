-- Competitive runs.
--
-- A run captures territory only when its runner switches it to "Competitive"
-- (finish-run popup, or the run's own screen for 24 hours). Free accounts get
-- 2 competitive runs per day, Premium has no limit.
--
-- "Per day" means the run's own run_date, the runner's local calendar day, so
-- the allowance resets at 00:00 where they live. A run from last night that
-- is switched on this morning still spends yesterday's allowance.
--
-- The two claim functions are patched in place at the bottom instead of being
-- pasted here again. If you re-create either one later, start from
-- pg_get_functiondef() on the live database, or this limit gets lost.

-- ── Ledger ──
-- run_id deliberately has no foreign key: territory_claims rows disappear with
-- their run, so counting those would let someone delete a run to get the slot
-- back while keeping the captured hexes.
create table public.competitive_runs (
  run_id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  run_day date not null,
  created_at timestamptz not null default now()
);

create index competitive_runs_user_day_idx on public.competitive_runs (user_id, run_day);

-- Only the security definer functions below touch it.
alter table public.competitive_runs enable row level security;
revoke all on public.competitive_runs from public, anon, authenticated;

insert into public.competitive_runs (run_id, user_id, run_day, created_at)
select r.id, tc.user_id, r.run_date, tc.created_at
from public.territory_claims tc
join public.runs r on r.id = tc.run_id
on conflict (run_id) do nothing;

-- ── Which day a run counts for ──
-- run_date is sent by the app. A local date is never more than one day away
-- from the UTC date, so anything further off is ignored.
create function public.competitive_run_day(p_run_id uuid)
returns date
language sql
stable
set search_path to 'public'
as $$
  select case when abs(r.run_date - utc.day) <= 1 then r.run_date else utc.day end
  from public.runs r
  cross join lateral (
    select (least(coalesce(r.started_at, r.created_at), now()) at time zone 'UTC')::date as day
  ) utc
  where r.id = p_run_id;
$$;

-- ── Allowance: the only place the daily limit is defined ──
create function public.competitive_allowance_for(p_user_id uuid, p_day date)
returns table (unlimited boolean, daily_limit int, used int)
language sql
stable
security definer
set search_path to 'public'
as $$
  select
    coalesce((
      select p.is_premium and (p.premium_expires_at is null or p.premium_expires_at > now())
      from public.profiles p where p.id = p_user_id
    ), false),
    2,
    (select count(*)::int from public.competitive_runs c where c.user_id = p_user_id and c.run_day = p_day);
$$;

create function public.get_competitive_allowance(p_date date)
returns table (unlimited boolean, daily_limit int, used int)
language sql
stable
security definer
set search_path to 'public'
as $$
  select * from public.competitive_allowance_for(auth.uid(), p_date);
$$;

-- ── Why a run can't become competitive (null = it can) ──
-- Takes a per-user lock first, so a double tap or two runs claimed at the
-- same moment can't both slip under the limit. Has to stay volatile: each
-- query needs a fresh snapshot after the lock is granted.
create function public.competitive_block_reason(p_run_id uuid, p_max_age interval)
returns text
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_run record;
  v_allowance record;
begin
  select user_id, claim_skipped_reason, coalesce(started_at, created_at) as ran_at
    into v_run
    from public.runs where id = p_run_id;

  perform pg_advisory_xact_lock(hashtextextended('competitive_run:' || v_run.user_id::text, 0));

  if exists (select 1 from public.competitive_runs where run_id = p_run_id) then
    return 'already_claimed';
  end if;

  -- Set by import-health-run. Without this, the toggle on the run's own
  -- screen would be a way around those checks.
  if v_run.claim_skipped_reason in ('duplicate', 'speed') then
    return v_run.claim_skipped_reason;
  end if;

  if v_run.ran_at < now() - p_max_age then
    return 'too_old';
  end if;

  select * into v_allowance
    from public.competitive_allowance_for(v_run.user_id, public.competitive_run_day(p_run_id));

  if not v_allowance.unlimited and v_allowance.used >= v_allowance.daily_limit then
    return 'daily_limit_reached';
  end if;

  return null;
end;
$$;

-- ── Record every successful claim, whichever function made it ──
create function public.record_competitive_run()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.competitive_runs (run_id, user_id, run_day)
  values (new.run_id, new.user_id, public.competitive_run_day(new.run_id));

  -- e.g. 'user_declined' on a watch run that is switched on later
  update public.runs set claim_skipped_reason = null
  where id = new.run_id and claim_skipped_reason is not null;

  return new;
end;
$$;

create trigger trg_record_competitive_run
after insert on public.territory_claims
for each row execute function public.record_competitive_run();

-- Supabase grants execute on new functions to every API role by default.
revoke execute on function
  public.competitive_run_day(uuid),
  public.competitive_allowance_for(uuid, date),
  public.get_competitive_allowance(date),
  public.competitive_block_reason(uuid, interval),
  public.record_competitive_run()
from public, anon, authenticated;

grant execute on function public.get_competitive_allowance(date) to authenticated;

-- ── Swap the old one-claim-a-day checks for the rule above ──
-- Fails loudly, changing nothing, if either function isn't what it expects.
do $patch$
declare
  v_patch record;
  v_def text;
  v_call constant text :=
$new$  v_block_reason := public.competitive_block_reason(p_run_id, interval '%s');
  if v_block_reason is not null then
    return jsonb_build_object('success', false, 'reason', v_block_reason);
  end if;$new$;
  v_declare constant text := E'  v_is_premium boolean;\n';
begin
  for v_patch in
    select * from (values
      (
        'public.claim_territory_from_run(uuid, text)'::regprocedure,
        '24 hours',
$old$  if exists (
    select 1 from public.territory_claims
    where user_id = v_user_id and created_at::date = current_date
  ) then
    return jsonb_build_object('success', false, 'reason', 'daily_limit_reached');
  end if;$old$
      ),
      (
        'public.claim_territory_for_user(uuid, uuid, text)'::regprocedure,
        '7 days',
$old$  if exists (
    select 1 from public.territory_claims tc
    join public.runs r on r.id = tc.run_id
    where tc.user_id = v_user_id and r.run_date = v_run_date
  ) then
    return jsonb_build_object('success', false, 'reason', 'daily_limit_reached');
  end if;$old$
      )
    ) as t(fn, max_age, old_check)
  loop
    v_def := replace(pg_get_functiondef(v_patch.fn), E'\r\n', E'\n');

    if (length(v_def) - length(replace(v_def, v_patch.old_check, ''))) <> length(v_patch.old_check)
       or (length(v_def) - length(replace(v_def, v_declare, ''))) <> length(v_declare) then
      raise exception 'Cannot patch %: the expected code was not found exactly once', v_patch.fn;
    end if;

    v_def := replace(v_def, v_patch.old_check, format(v_call, v_patch.max_age));
    v_def := replace(v_def, v_declare, v_declare || E'  v_block_reason text;\n');
    execute v_def;
  end loop;
end;
$patch$;
