/**
 * Foreground GPS watch that keeps itself alive, about one fix per second.
 *
 * On iOS, expo-location ends a watch for good on *any* CoreLocation error,
 * including the harmless temporary "location unknown" one that's common
 * indoors, and iOS may also pause updates by itself while the phone is still.
 * Either way the map dot froze until the app was restarted, so a watch that
 * errors or goes quiet is restarted here.
 *
 * Screen-off tracking is locationTask.ts's job; this only covers the app being open.
 */
import * as Location from 'expo-location';
import { AppState } from 'react-native';
import { isValidFix } from './gpsTracking';

const CHECK_EVERY_MS = 2_000;
/** Fixes normally come every second, so this much silence means the watch stalled. */
const STALLED_AFTER_MS = 15_000;
/** How long a watch gets to come back by itself after the app is reopened. */
const RESUME_GRACE_MS = 3_000;

// No distanceInterval on purpose: any value makes the OS report nothing while
// the phone is still. timeInterval is Android-only; iOS sends about 1 per second.
const WATCH_OPTIONS: Location.LocationOptions = {
  accuracy: Location.Accuracy.BestForNavigation,
  timeInterval: 1000,
};

export function watchLiveLocation(onFix: (fix: Location.LocationObject) => void): { remove: () => void } {
  let removed = false;
  let subscription: Location.LocationSubscription | null = null;
  let currentAttempt = 0;
  let lastSignalAt = Date.now();

  const start = async () => {
    const attempt = ++currentAttempt;
    const isCurrent = () => !removed && attempt === currentAttempt;
    lastSignalAt = Date.now();
    try {
      const started = await Location.watchPositionAsync(
        // Android's "improve accuracy" dialog may only be shown once, not on every restart.
        { ...WATCH_OPTIONS, mayShowUserSettingsDialog: attempt === 1 },
        (fix) => {
          if (!isCurrent()) return;
          lastSignalAt = Date.now();
          if (isValidFix(fix)) onFix(fix);
        },
        (reason) => {
          console.warn('Location watch stopped, restarting:', reason);
          if (isCurrent()) lastSignalAt = 0;
        },
      );
      if (!isCurrent()) {
        started.remove();
        return;
      }
      subscription?.remove();
      subscription = started;
    } catch (e) {
      console.warn('watchLiveLocation failed to start, will retry:', e);
    }
  };

  const watchdog = setInterval(() => {
    if (AppState.currentState === 'active' && Date.now() - lastSignalAt > STALLED_AFTER_MS) void start();
  }, CHECK_EVERY_MS);

  const appStateSubscription = AppState.addEventListener('change', (next) => {
    if (next === 'active') lastSignalAt = Date.now() - STALLED_AFTER_MS + RESUME_GRACE_MS;
  });

  void start();

  return {
    remove() {
      removed = true;
      clearInterval(watchdog);
      appStateSubscription.remove();
      subscription?.remove();
      subscription = null;
    },
  };
}
