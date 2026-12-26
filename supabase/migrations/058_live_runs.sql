-- "Running now" on the Map tab: with Premium you see other people's tiles fill
-- in, one after another, while they run.
--
-- This shows where somebody is, so the server decides what anyone gets to see:
--  * Only runs whose runner chose to share them: with everyone, or with friends
--    (people they follow who follow them back). A follower alone is not enough,
--    because anybody can follow anybody.
--  * Never between two people of whom one blocked the other.
--  * Without any delay: whoever may watch sees where the runner is right now, and
--    the app says so when it asks them. Only the tiles within 200 m of the start
--    are missing, because most people start at home. The phone never sends those
--    (services/liveTiles.ts).
--  * Nothing is kept. Stopping the run deletes it, and a run that went silent is
--    hidden after 10 minutes and deleted soon after.
--
-- The tables have no policies on purpose: they are only reachable through the
-- functions below. Changes nothing that exists.

create table public.live_runs (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  -- Made up by the phone for every run, to tell a new run from the one before.
  run_key uuid not null,
  audience text not null check (audience in ('friends', 'everyone')),
  updated_at timestamptz not null default now()
);

create table public.live_run_tiles (
  user_id uuid not null references public.live_runs(user_id) on delete cascade,
  hex_col integer not null,
  hex_row integer not null,
  -- The order in which they were crossed.
  place bigint generated always as identity,
  primary key (user_id, hex_col, hex_row)
);

alter table public.live_runs enable row level security;
alter table public.live_run_tiles enable row level security;
revoke all on public.live_runs, public.live_run_tiles from public, anon, authenticated;

-- ── The runner's side ──

create function public.share_live_tiles(p_run_key uuid, p_audience text, p_tiles jsonb)
returns void
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_me uuid := auth.uid();
begin
  if v_me is null then
    raise exception 'not signed in';
  end if;
  if jsonb_typeof(p_tiles) is distinct from 'array' or jsonb_array_length(p_tiles) > 100 then
    raise exception 'invalid tiles';
  end if;

  -- The tiles of an earlier run go with it.
  delete from public.live_runs where user_id = v_me and run_key <> p_run_key;

  insert into public.live_runs (user_id, run_key, audience)
  values (v_me, p_run_key, p_audience)
  on conflict (user_id) do update set audience = excluded.audience, updated_at = now();

  -- 2000 tiles is about 100 km.
  if (select count(*) from public.live_run_tiles where user_id = v_me) >= 2000 then
    return;
  end if;

  insert into public.live_run_tiles (user_id, hex_col, hex_row)
  select v_me, (tile->>0)::int, (tile->>1)::int
  from jsonb_array_elements(p_tiles) with ordinality as sent(tile, nr)
  order by nr
  on conflict do nothing;
end;
$$;

create function public.stop_live_run()
returns void
language sql
security definer
set search_path to 'public'
as $$
  delete from public.live_runs where user_id = auth.uid();
$$;

-- ── The watcher's side ──

-- Friends first, then whoever runs closest to the tile in the middle of the map.
create function public.get_live_runs(p_col integer, p_row integer)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_me uuid := auth.uid();
  v_runs jsonb;
begin
  if not exists (
    select 1 from public.profiles
    where id = v_me and is_premium and (premium_expires_at is null or premium_expires_at > now())
  ) then
    return jsonb_build_object('success', false, 'reason', 'needs_premium');
  end if;

  with allowed as (
    select lr.user_id, f.is_friend
    from public.live_runs lr
    cross join lateral (
      select exists (select 1 from public.followers where follower_id = lr.user_id and following_id = v_me)
         and exists (select 1 from public.followers where follower_id = v_me and following_id = lr.user_id) as is_friend
    ) f
    where lr.user_id <> v_me
      and lr.updated_at > now() - interval '10 minutes'
      and (lr.audience = 'everyone' or f.is_friend)
      and not public.is_blocked_with(lr.user_id)
  ),
  runs as (
    select t.user_id,
      jsonb_agg(jsonb_build_array(t.hex_col, t.hex_row) order by t.place) as tiles,
      (array_agg(t.hex_col order by t.place desc))[1] as last_col,
      (array_agg(t.hex_row order by t.place desc))[1] as last_row
    from public.live_run_tiles t
    join allowed a on a.user_id = t.user_id
    group by t.user_id
  ),
  nearest as (
    select r.*, a.is_friend,
      power(1.5 * (r.last_col - p_col)::float8, 2)
        + 3 * power((r.last_row - p_row) + (r.last_col - p_col) / 2.0::float8, 2) as distance
    from runs r
    join allowed a on a.user_id = r.user_id
    order by a.is_friend desc, distance
    limit 30
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'user_id', n.user_id,
      'name', coalesce(nullif(p.display_name, ''), p.username),
      'avatar_url', p.avatar_url,
      'color', p.trail_color,
      'tiles', n.tiles) order by n.is_friend desc, n.distance), '[]'::jsonb)
    into v_runs
    from nearest n
    join public.profiles p on p.id = n.user_id;

  return jsonb_build_object('success', true, 'runs', v_runs);
end;
$$;

-- New functions are open to everyone by default.
revoke execute on function
  public.share_live_tiles(uuid, text, jsonb), public.stop_live_run(), public.get_live_runs(integer, integer)
from public, anon, authenticated, service_role;
grant execute on function
  public.share_live_tiles(uuid, text, jsonb), public.stop_live_run(), public.get_live_runs(integer, integer)
to authenticated;

-- Runs whose phone died or lost its connection before it could say it stopped.
select cron.schedule('clear-live-runs', '*/10 * * * *',
  $$delete from public.live_runs where updated_at < now() - interval '10 minutes'$$);
