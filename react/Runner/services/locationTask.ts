/**
 * Background GPS task – keeps recording a run's route while the app is
 * backgrounded or the screen is locked (phone in a pocket/armband).
 *
 * `TaskManager.defineTask` must run at module scope, before anything else,
 * so Android/iOS can wake the task even when the app wasn't in the
 * foreground. It's imported once from the root layout for that reason —
 * importing it lazily from inside a screen would register it too late for
 * background-launched callbacks.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

export const LOCATION_TASK_NAME = 'zoneruns-background-location';

const LAST_LOCATION_KEY = '@runner:last_location';
/** Fixes arrive every second; the cache only needs to be roughly current. */
const CACHE_WRITE_EVERY_MS = 10_000;
let lastCacheWriteAt = 0;

export interface CachedLocation {
  latitude: number;
  longitude: number;
}

/**
 * Last GPS fix from any previous session. The Run tab paints the map with
 * this immediately on a cold start instead of staying on a full-screen
 * spinner until a fresh BestForNavigation fix comes in — which, outdoors
 * with no assisted-GPS cache yet, can take 10+ seconds. Display-only: it's
 * never used to seed an actual run's route (see `lokacijaSveza` in
 * app/(tabs)/index.tsx), only to make the tab feel instant.
 */
export async function getCachedLocation(): Promise<CachedLocation | null> {
  try {
    const raw = await AsyncStorage.getItem(LAST_LOCATION_KEY);
    return raw ? (JSON.parse(raw) as CachedLocation) : null;
  } catch {
    return null;
  }
}

export async function cacheLocation(latitude: number, longitude: number): Promise<void> {
  if (Date.now() - lastCacheWriteAt < CACHE_WRITE_EVERY_MS) return;
  lastCacheWriteAt = Date.now();
  try {
    await AsyncStorage.setItem(LAST_LOCATION_KEY, JSON.stringify({ latitude, longitude }));
  } catch {
    // best-effort — a cache write failing shouldn't break location tracking
  }
}

type LocationListener = (locations: Location.LocationObject[]) => void;

let listener: LocationListener | null = null;

/** The active run screen calls this to receive points as they arrive. */
export function setBackgroundLocationListener(fn: LocationListener | null) {
  listener = fn;
}

TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }) => {
  if (error) {
    console.warn('Error tracking location in background:', error.message);
    return;
  }
  const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations;
  if (locations?.length) listener?.(locations);
});

export async function startBackgroundLocationTracking(): Promise<boolean> {
  try {
    // Always (re)register, even if the task is already running: one left over
    // from a run that was killed mid-way keeps its old options otherwise.
    await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
      accuracy: Location.Accuracy.BestForNavigation,
      // No distanceInterval: it silences GPS completely while the runner stands
      // still, which left short test runs with too few points to claim anything.
      timeInterval: 1000,
      // iOS defaults this to true: once it decides the runner has stopped it
      // turns GPS off, and it's not guaranteed to come back on mid-run.
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.Fitness,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'ZoneRuns is running',
        notificationBody: 'Tracking your run route …',
      },
    });

    // Asked only after tracking has started, so an unanswered prompt can't hold
    // up the first fixes. Best-effort: on Android 11+ this routes the user to
    // system settings rather than an in-app dialog, and may not resolve
    // "granted" even though the foreground service above works without it.
    void Location.requestBackgroundPermissionsAsync().catch(() => null);
    return true;
  } catch (e) {
    console.warn('startBackgroundLocationTracking exception:', e);
    return false;
  }
}

export async function stopBackgroundLocationTracking(): Promise<void> {
  try {
    const started = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
    if (started) await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
  } catch (e) {
    console.warn('stopBackgroundLocationTracking exception:', e);
  }
}
