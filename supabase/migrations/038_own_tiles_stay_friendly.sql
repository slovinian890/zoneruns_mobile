-- Your own tiles are always friendly to you.
--
-- 017 made a tile you captured for a group an enemy tile once you left that
-- group, switched to another or went solo, so running your usual route damaged
-- your own tiles. If it finished one off, the whole capture failed, because
-- attack_notifications refuses an alert whose attacker is also the victim.
--
-- Now a tile you hold is yours whichever group it was captured for, and it moves
-- to whoever you're running for (a group, or just you) when you run over it again.
-- Everything else is as before: your group's tiles are friendly, the rest aren't.
--
-- The app mirrors this rule in isHexAlly() (services/territoryService.ts) and
-- isAlly() (components/hex-battle-map.tsx).
create or replace function public.is_hex_ally(
  p_owner_user uuid, p_owner_group uuid, p_actor_user uuid, p_actor_group uuid
) returns boolean
language sql
immutable
set search_path to 'public'
as $$
  select coalesce(p_owner_user = p_actor_user, false)
      or (p_owner_user is not null and coalesce(p_owner_group = p_actor_group, false));
$$;
