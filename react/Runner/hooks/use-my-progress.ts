import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { keepSame } from '@/services/keepSame';
import { cacheProgress, getCachedProgress, type MyProgress } from '@/services/myProgress';
import { getMyRunSummaries } from '@/services/runsService';
import { getCurrentUserStats } from '@/services/statsService';

/** The runner's own runs and stats: at once what the phone remembers, then what the server says, again on every visit. */
export function useMyProgress() {
  const [progress, setProgress] = useState<MyProgress | null>(null);
  const [hasFailed, setHasFailed] = useState(false);

  const reload = useCallback(async () => {
    const [runs, { stats }] = await Promise.all([getMyRunSummaries(), getCurrentUserStats()]);
    setHasFailed(!runs || !stats);
    if (!runs || !stats) return;
    const latest = { userId: stats.user_id, runs, stats };
    setProgress((shown) => keepSame(shown, latest));
    cacheProgress(latest);
  }, []);

  useFocusEffect(
    useCallback(() => {
      getCachedProgress().then((cached) => cached && setProgress((shown) => shown ?? cached));
      void reload();
    }, [reload]),
  );

  return { progress, hasFailed, reload };
}
