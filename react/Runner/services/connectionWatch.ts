/**
 * Tells a run when the phone loses its internet connection and when it's back.
 *
 * Only a connection that was there and then went away counts as lost, so a run
 * started offline (airplane mode, no data plan) still records normally.
 */
import NetInfo, { NetInfoState } from '@react-native-community/netinfo';

/** Shorter dropouts, like switching from Wi-Fi to mobile data, are ignored. */
export const LOST_AFTER_MS = 5_000;

/** Null while it isn't known yet. "Reachable" also catches having signal but no working data. */
function isOnline(state: NetInfoState): boolean | null {
  if (state.isConnected === false || state.isInternetReachable === false) return false;
  return state.isConnected && state.isInternetReachable ? true : null;
}

export function watchConnection(onChange: (online: boolean) => void): { remove: () => void } {
  let wasOnline = false;
  let reportedLost = false;
  let lostTimer: ReturnType<typeof setTimeout> | null = null;

  const clearLostTimer = () => {
    if (lostTimer) clearTimeout(lostTimer);
    lostTimer = null;
  };

  const unsubscribe = NetInfo.addEventListener((state) => {
    const online = isOnline(state);
    if (online === null) return;

    if (online) {
      wasOnline = true;
      clearLostTimer();
      if (reportedLost) {
        reportedLost = false;
        onChange(true);
      }
      return;
    }

    if (!wasOnline || reportedLost || lostTimer) return;
    lostTimer = setTimeout(() => {
      lostTimer = null;
      reportedLost = true;
      onChange(false);
    }, LOST_AFTER_MS);
  });

  return {
    remove() {
      clearLostTimer();
      unsubscribe();
    },
  };
}
