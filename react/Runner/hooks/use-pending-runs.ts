import { useEffect, useState } from 'react';

import { getCurrentUser } from '@/services/authService';
import { getPendingRuns, subscribeToPendingRuns, type PendingRun } from '@/services/pendingRuns';

/** The runs that are still only on this phone, newest first. Calls `onUploaded` when one of them has left. */
export function usePendingRuns(onUploaded: () => void): PendingRun[] {
  const [runs, setRuns] = useState<PendingRun[]>([]);

  useEffect(() => {
    let isCurrent = true;
    let count = 0;
    const load = async () => {
      const user = await getCurrentUser();
      const latest = user ? await getPendingRuns(user.id) : [];
      if (!isCurrent) return;
      if (latest.length < count) onUploaded();
      count = latest.length;
      setRuns(latest);
    };
    void load();
    const unsubscribe = subscribeToPendingRuns(() => void load());
    return () => {
      isCurrent = false;
      unsubscribe();
    };
  }, [onUploaded]);

  return runs;
}
