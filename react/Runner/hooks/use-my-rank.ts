import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { getTileBoard } from '@/services/leaderboardService';

const PLACES_CHECKED = 100;

/** The runner's place on the all-time board. Null when it isn't known, or not among the first hundred. */
export function useMyRank(userId: string): number | null {
  const [rank, setRank] = useState<number | null>(null);

  useFocusEffect(
    useCallback(() => {
      let isCurrent = true;
      getTileBoard({ of: 'runners', period: 'all-time', limit: PLACES_CHECKED }).then((board) => {
        if (isCurrent && board) setRank(board.find(({ id }) => id === userId)?.rank ?? null);
      });
      return () => {
        isCurrent = false;
      };
    }, [userId]),
  );

  return rank;
}
