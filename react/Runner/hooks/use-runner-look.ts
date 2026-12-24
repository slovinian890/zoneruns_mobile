import { useEffect, useSyncExternalStore } from 'react';

import { getRunnerLook, requestRunnerLook, subscribeToRunnerLooks, type RunnerLook } from '@/services/runnerLooks';

/** Undefined until it's known, and without a runner. */
export function useRunnerLook(userId: string | null | undefined): RunnerLook | undefined {
  useEffect(() => {
    if (userId) requestRunnerLook(userId);
  }, [userId]);
  return useSyncExternalStore(subscribeToRunnerLooks, () => (userId ? getRunnerLook(userId) : undefined));
}
