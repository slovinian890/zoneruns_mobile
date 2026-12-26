import { useSyncExternalStore } from 'react';

import { getFollowedRunners, subscribeToFollowedRunners } from '@/services/followedRunners';

/** Ids of the runners this one follows, or null until they're loaded. */
export const useFollowedRunners = () => useSyncExternalStore(subscribeToFollowedRunners, getFollowedRunners);
