import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { getCurrentUser } from '@/services/authService';
import { getGroupStats, getMyActiveGroup, getMyGroups } from '@/services/groupsService';
import { getTileBoard } from '@/services/leaderboardService';
import { keepSame } from '@/services/keepSame';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import { getNewGroupMessageCount } from '@/services/notificationCountsService';
import { tilesFromArea } from '@/services/tiles';

export interface MyGroup {
  id: string;
  name: string;
  color: string;
  /** Held by all its members together. */
  tiles: number;
  /** On this week's board. Null when it isn't on it: private, or nobody ran. */
  weekPlace: number | null;
  newMessages: number;
}

export interface MyGroups {
  /** The one you run for, or else the one you joined last. Null when you aren't in any. */
  group: MyGroup | null;
  /** How many you're in. */
  count: number;
}

const CACHE_KEY = 'my_group';

async function loadMyGroups(userId: string): Promise<MyGroups | null> {
  const [mine, active] = await Promise.all([getMyGroups(), getMyActiveGroup()]);
  if (!mine.success || !mine.groups) return null;
  const group = mine.groups.find(({ id }) => id === active?.group_id) ?? mine.groups[0];
  if (!group) return { group: null, count: 0 };

  const [members, board, newMessages] = await Promise.all([
    getGroupStats(group.id),
    getTileBoard({ of: 'groups', period: 'week' }),
    getNewGroupMessageCount(userId, group.id),
  ]);
  const { id, name, color } = group;
  return {
    group: {
      id,
      name,
      color,
      tiles: members.reduce((sum, member) => sum + tilesFromArea(member.area_m2), 0),
      weekPlace: board?.find((entry) => entry.id === id)?.rank ?? null,
      newMessages,
    },
    count: mine.groups.length,
  };
}

/** The runner's own group with what's new in it. Null until it's known. */
export function useMyGroup() {
  const [groups, setGroups] = useState<MyGroups | null>(null);

  const reload = useCallback(async () => {
    const user = await getCurrentUser();
    if (!user) return;
    const key = `${CACHE_KEY}:${user.id}`;
    getCachedJSON<MyGroups>(key).then((cached) => cached && setGroups((shown) => shown ?? cached));
    const latest = await loadMyGroups(user.id);
    if (!latest) return;
    setGroups((shown) => keepSame(shown, latest));
    setCachedJSON(key, latest);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  return { groups, reload };
}
