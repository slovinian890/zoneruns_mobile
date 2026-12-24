import { useEffect, useMemo, useState } from 'react';

import { landKey, listLands } from '@/components/map/tile-data';
import { supabase, type HexCell } from '@/services/supabase';
import { countLandTiles } from '@/services/territoryService';

export interface Land {
  /** What the owner is called: the group's name, or the runner's. */
  name: string;
  avatarUrl: string | null;
  /** All of its tiles, also the ones not in view. Null when that isn't known. */
  tiles: number | null;
}

const MAX_AGE_MS = 60_000;
/** Names are only written on this many lands. The closest ones come first. */
const MAX_LANDS = 40;

const known = new Map<string, { land: Land; at: number }>();

async function loadLands(owners: HexCell[]): Promise<void> {
  const runnerIds = owners.filter((tile) => !tile.ownerGroupId).map((tile) => tile.userId);
  const [people, counts] = await Promise.all([
    runnerIds.length > 0
      ? supabase.from('profiles').select('id, display_name, avatar_url').in('id', runnerIds)
      : { data: [] },
    Promise.all(owners.map(countLandTiles)),
  ]);
  const profiles = new Map((people.data ?? []).map((profile) => [profile.id, profile]));

  owners.forEach((tile, i) => {
    const profile = tile.ownerGroupId ? undefined : profiles.get(tile.userId);
    const land = {
      name: tile.ownerGroupId ? (tile.groupName ?? 'Group') : profile?.display_name || tile.username || 'Runner',
      avatarUrl: profile?.avatar_url ?? null,
      tiles: counts[i],
    };
    known.set(landKey(tile), { land, at: Date.now() });
  });
}

/** Who owns the land on the map, by land key. Lands that are still loading are missing. */
export function useLands(tiles: HexCell[]): Map<string, Land> {
  const [loads, setLoads] = useState(0);
  const owners = useMemo(() => listLands(tiles).slice(0, MAX_LANDS), [tiles]);

  useEffect(() => {
    const outdated = owners.filter((tile) => {
      const answer = known.get(landKey(tile));
      return !answer || Date.now() - answer.at > MAX_AGE_MS;
    });
    if (outdated.length === 0) return;
    let isCurrent = true;
    loadLands(outdated)
      .catch((error) => console.warn('loadLands error:', error))
      .finally(() => {
        if (isCurrent) setLoads((count) => count + 1);
      });
    return () => {
      isCurrent = false;
    };
  }, [owners]);

  return useMemo(() => {
    const lands = new Map<string, Land>();
    for (const tile of owners) {
      const answer = known.get(landKey(tile));
      if (answer) lands.set(landKey(tile), answer.land);
    }
    return lands;
    // `loads` says that `known` has new answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owners, loads]);
}
