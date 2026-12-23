-- Being in a group is enough for a competitive run to count for it.
--
-- Until now a run only captured tiles for the group if its runner had also
-- pressed "Run for this clan" on the group's screen. Without that, the tiles
-- stayed personal and a teammate's tiles were attacked like an enemy's.
--
--  * Joining or creating a group makes it your active one, unless you already
--    have one. Leaving it moves you to another group you're in, if any.
--    Going solo on the group's screen still works, and stays until you change it.
--  * Tiles you or a teammate captured before joining become the group's when a
--    run for that group crosses them, instead of being attacked.
--  * A run without a loop treats the group's tiles like your own, the same way
--    a loop already did.
--  * A teammate whose tile you take over gets their total recalculated. It used
--    to go stale, so the group's score counted that tile twice.

-- ── Active group follows membership ──
create function public.latest_group_of(p_user_id uuid, p_except_group_id uuid default null)
returns uuid
language sql
stable
set search_path to 'public'
as $$
  select group_id from public.group_members
  where user_id = p_user_id and group_id is distinct from p_except_group_id
  order by joined_at desc
  limit 1;
$$;

create function public.activate_group_on_join()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.profiles
    set active_group_id = new.group_id
    where id = new.user_id and active_group_id is null;
  return new;
end;
$$;

create trigger trg_activate_group_on_join
after insert on public.group_members
for each row execute function public.activate_group_on_join();

create or replace function public.clear_active_group_on_member_leave()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.profiles
    set active_group_id = public.latest_group_of(id, old.group_id)
    where id = old.user_id and active_group_id = old.group_id;
  return old;
end;
$$;

-- Deleting a whole group needs its own trigger, and a "before" one: the foreign
-- key on active_group_id empties the column before the one above gets to run.
create function public.move_members_off_deleted_group()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  update public.profiles
    set active_group_id = public.latest_group_of(id, old.id)
    where active_group_id = old.id;
  return old;
end;
$$;

create trigger trg_move_members_off_deleted_group
before delete on public.groups
for each row execute function public.move_members_off_deleted_group();

revoke execute on function
  public.latest_group_of(uuid, uuid),
  public.activate_group_on_join(),
  public.move_members_off_deleted_group()
from public, anon, authenticated, service_role;

-- People who are already in a group but never picked one.
update public.profiles
  set active_group_id = public.latest_group_of(id)
  where active_group_id is null and public.latest_group_of(id) is not null;

-- ── Both claim functions, patched in place (see 035 for why) ──
-- Fails loudly, changing nothing, if either one isn't what it expects.
do $patch$
declare
  v_patch record;
  v_def text;
  v_phone constant regprocedure := 'public.claim_territory_from_run(uuid, text)'::regprocedure;
  v_watch constant regprocedure := 'public.claim_territory_for_user(uuid, uuid, text)'::regprocedure;

  v_area_old constant text :=
$old$  select extensions.ST_Area(public.hex_polygon(hex_col, hex_row)::extensions.geography)
    into v_hex_area_m2
$old$;
  v_area_new constant text :=
$new$  -- Personal tiles of anyone running for this group join it before the run is scored.
  if v_group_id is not null then
    update public.hex_claims hc
      set owner_group_id = v_group_id
      from tmp_before_hex t
      join public.profiles p on p.id = t.owner
      where hc.hex_col = t.hex_col and hc.hex_row = t.hex_row
        and t.ogid is null and p.active_group_id = v_group_id;

    update tmp_before_hex t
      set ogid = v_group_id
      from public.profiles p
      where p.id = t.owner and t.ogid is null and p.active_group_id = v_group_id;
  end if;

$new$ || v_area_old;
begin
  for v_patch in
    select * from (values
      (v_phone, v_area_old, v_area_new),
      (v_watch, v_area_old, v_area_new),
      (v_phone,
$old$          run_id = p_run_id,
          claimed_at = now()
      from tmp_before_hex t
      where hc.hex_col = t.hex_col and hc.hex_row = t.hex_row
        and t.owner = v_user_id and hc.max_level < 10;$old$,
$new$          user_id = v_user_id,
          owner_group_id = v_group_id,
          run_id = p_run_id,
          claimed_at = now()
      from tmp_before_hex t
      where hc.hex_col = t.hex_col and hc.hex_row = t.hex_row
        and public.is_hex_ally(t.owner, t.ogid, v_user_id, v_group_id) and hc.max_level < 10;$new$),
      (v_phone,
$old$      where owner is not null and not public.is_hex_ally(owner, ogid, v_user_id, v_group_id) and lvl = 1
  loop$old$,
$new$      where owner is not null and (lvl = 1 or public.is_hex_ally(owner, ogid, v_user_id, v_group_id))
  loop$new$),
      (v_watch,
$old$      where v_interior_mode and owner is not null and not public.is_hex_ally(owner, ogid, v_user_id, v_group_id) and lvl = 1
  loop$old$,
$new$      where v_interior_mode and owner is not null and (lvl = 1 or public.is_hex_ally(owner, ogid, v_user_id, v_group_id))
  loop$new$)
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
