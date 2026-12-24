import { useCallback, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { getCurrentUser } from '@/services/authService';
import { clearAccessRequestedFlag, isAvailable, requestReadAccess } from '@/services/healthImport/healthKitClient';
import { clearAllForUser, getQueue, oldestFirst } from '@/services/healthImport/queue';
import {
  clearLastCheckedAt,
  getLastCheckedAt,
  isHealthImportEnabled,
  setHealthImportEnabled,
  setLastCheckedAt,
} from '@/services/healthImport/settings';
import { syncNow } from '@/services/healthImport/sync';
import type { PendingWatchRun } from '@/services/healthImport/types';
import { showInfo } from '@/services/toast';

/** How many runs there were when the review opened, and how many are done. */
interface ReviewCount {
  total: number;
  handled: number;
}

/**
 * Runs recorded on an Apple Watch: whether importing them is on, and the ones
 * waiting for a review. Looks for new ones every time the screen is opened, so
 * no separate check in the background is needed. iPhone only: on Android it
 * stays off and empty.
 */
export function useWatchRuns() {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastChecked, setLastChecked] = useState<string | null>(null);
  const [queue, setQueue] = useState<PendingWatchRun[]>([]);
  const [isReviewing, setIsReviewing] = useState(false);
  // Stays as it was after the review ends, because the popup still shows "2 of 3" while it slides away.
  const [review, setReview] = useState<ReviewCount>({ total: 0, handled: 0 });

  const refreshQueue = useCallback(async (userId: string) => {
    const waiting = oldestFirst(await getQueue(userId));
    setQueue(waiting);
    return waiting;
  }, []);

  const check = useCallback(async (userId: string) => {
    const { ran } = await syncNow(userId);
    if (ran) {
      const now = new Date().toISOString();
      await setLastCheckedAt(userId, now);
      setLastChecked(now);
    }
    return { ran, waiting: await refreshQueue(userId) };
  }, [refreshQueue]);

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'ios') return;
      const load = async () => {
        const user = await getCurrentUser();
        if (!user) return;
        const isOn = await isHealthImportEnabled(user.id);
        setEnabled(isOn);
        setLastChecked(await getLastCheckedAt(user.id));
        await refreshQueue(user.id);
        if (isOn) await check(user.id);
      };
      void load();
    }, [check, refreshQueue]),
  );

  const turnOn = async () => {
    if (!isAvailable()) {
      showInfo('Not available', 'Apple Health isn’t available on this device.');
      return;
    }
    const user = await getCurrentUser();
    if (!user) return;

    setBusy(true);
    try {
      await requestReadAccess();
      await setHealthImportEnabled(user.id, true);
      setEnabled(true);
      const { ran, waiting } = await check(user.id);
      // Apple Health never says whether reading was allowed, only that it was
      // asked. Finding nothing is the only sign, so this is a hint and not an error.
      if (ran && waiting.length === 0) {
        showInfo('No runs found?', 'Check Health → Sharing → Apps → ZoneRuns to confirm access is turned on.');
      }
    } finally {
      setBusy(false);
    }
  };

  const checkNow = async () => {
    const user = await getCurrentUser();
    if (!user) return;
    setBusy(true);
    try {
      await check(user.id);
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    const user = await getCurrentUser();
    if (!user) return;
    await clearAllForUser(user.id);
    await clearAccessRequestedFlag();
    await setHealthImportEnabled(user.id, false);
    await clearLastCheckedAt(user.id);
    setEnabled(false);
    setLastChecked(null);
    setQueue([]);
  };

  /** Off: explains what is read and turns it on. On: check again, or turn it off. */
  const openOptions = () => {
    if (busy) return;
    if (!enabled) {
      Alert.alert(
        'Apple Watch runs',
        'ZoneRuns reads your outdoor runs and their GPS routes from Apple Health. That way runs you record on your Apple Watch, even without your phone, can be reviewed and take tiles. Nothing is saved until you choose to post each run.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Continue', onPress: () => void turnOn() },
        ],
      );
      return;
    }
    Alert.alert('Apple Watch runs', 'Turning this off stops the import and clears runs that still wait for a review.', [
      { text: 'Check for new runs', onPress: () => void checkNow() },
      { text: 'Turn off', style: 'destructive', onPress: () => void turnOff() },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const startReview = () => {
    if (queue.length === 0) return;
    setReview({ total: queue.length, handled: 0 });
    setIsReviewing(true);
  };

  /** Call when a run was posted or thrown away: shows the next one, or ends the review after the last. */
  const reviewNext = async () => {
    const handled = review.handled + 1;
    setReview({ ...review, handled });
    const user = await getCurrentUser();
    if (user) await refreshQueue(user.id);
    if (handled >= review.total) setIsReviewing(false);
  };

  return {
    enabled,
    busy,
    /** ISO time, or null when it was never checked. */
    lastChecked,
    /** Oldest first. */
    queue,
    isReviewing,
    review,
    openOptions,
    startReview,
    reviewNext,
    closeReview: () => setIsReviewing(false),
  };
}

export type WatchRuns = ReturnType<typeof useWatchRuns>;
