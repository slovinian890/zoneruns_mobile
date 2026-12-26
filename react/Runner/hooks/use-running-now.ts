import { useSyncExternalStore } from 'react';

import { getRunningNow, subscribeToRunningNow } from '@/services/presenceService';

/** The followed runners who are on a run right now, by user id. */
export const useRunningNow = () => useSyncExternalStore(subscribeToRunningNow, getRunningNow);

/** False for people this runner doesn't follow. Only draws again when this runner starts or stops. */
export const useIsRunning = (userId: string | null | undefined): boolean =>
  useSyncExternalStore(subscribeToRunningNow, () => !!userId && getRunningNow().has(userId));
