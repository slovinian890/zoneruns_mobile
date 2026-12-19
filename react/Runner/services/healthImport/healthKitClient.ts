// Garmin sync plan, Phase 3 — the ONLY file in this app that imports
// @kingstinct/react-native-healthkit. Every other file in services/
// healthImport/ (and everything outside it) goes through the functions
// below, never the library directly — so Android/web builds, and this
// module's own Jest tests, never need to know the library exists.
//
// Checked against the installed v16.2.0 types (node_modules/@kingstinct/
// react-native-healthkit/src) and its README on 2026-12-19:
//   - requestAuthorization takes ONE arg: `{ toRead?, toShare? }`.
//   - queryWorkoutSamplesWithAnchor's filter takes `workoutActivityType` as
//     the WorkoutActivityType ENUM (running = 37), not an
//     HKWorkoutTypeIdentifier-style string.
//   - getWorkoutRoutes() / getStatistic() are METHODS on each returned
//     workout object, not free functions.
//   - There is no `.dispose()` anywhere in this version's types (not in
//     this package, not in react-native-nitro-modules) — not called here.
//     If a future version adds real native-handle lifecycle management,
//     bring it back.
//   - The README (line ~67) warns that reading a HealthKit type you never
//     *requested* — even one you were only ever granted or denied, not
//     "never asked about" — can crash the app outright, not just fail.
//     Every read function below is guarded by hasRequestedAccess() for
//     exactly this reason: see requestReadAccess()'s doc comment.

import { Platform } from 'react-native';
import Constants from 'expo-constants';
import HealthKit, {
  WorkoutActivityType,
  WorkoutTypeIdentifier,
  WorkoutRouteTypeIdentifier,
  UpdateFrequency,
  type WorkoutProxyTyped,
  type WorkoutRoute,
} from '@kingstinct/react-native-healthkit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isOwnBundleWorkout } from './convert';

export { UpdateFrequency };
export type { WorkoutRoute };
// The raw `WorkoutProxy` nitro-spec type isn't part of the package's public
// exports (confirmed via tsc: only the "Typed" variant, with metadata typed
// instead of AnyMap, is) — this is what queryWorkoutSamplesWithAnchor
// actually hands back, and what every function below takes/returns.
export type WorkoutProxy = WorkoutProxyTyped;

const OUR_BUNDLE_ID = Constants.expoConfig?.ios?.bundleIdentifier ?? 'com.filip90.runner';

const READ_TYPES = [
  WorkoutTypeIdentifier,
  WorkoutRouteTypeIdentifier,
  'HKQuantityTypeIdentifierHeartRate',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
] as const;

const ACCESS_REQUESTED_KEY = '@runner:healthAccessRequested';

/** Platform + native-module check. False on Android/web and in Expo Go. */
export function isAvailable(): boolean {
  return Platform.OS === 'ios' && HealthKit.isHealthDataAvailable();
}

/**
 * Whether requestReadAccess() has ever completed on this device. HealthKit
 * never reports whether the user actually GRANTED each permission (only
 * whether they were asked) — this flag exists purely to satisfy the
 * library's own crash warning: every read call below needs toRead to have
 * been requested at least once, ever, regardless of the user's answer.
 */
export async function hasRequestedAccess(): Promise<boolean> {
  return (await AsyncStorage.getItem(ACCESS_REQUESTED_KEY)) === 'true';
}

/**
 * Prompts the system permission sheet for every type this feature reads.
 * Call this from the Settings toggle before the first sync — never from
 * a background/foreground sync path, since a sync can run before the
 * user has ever opened Settings. Resolves to whatever the native call
 * returns (whether the *prompt* completed), not whether access was
 * granted — there is no way to ask HealthKit that; see the "No runs
 * found?" hint shown elsewhere instead of trusting this as a grant signal.
 */
export async function requestReadAccess(): Promise<boolean> {
  if (!isAvailable()) return false;
  try {
    const result = await HealthKit.requestAuthorization({ toRead: [...READ_TYPES] });
    await AsyncStorage.setItem(ACCESS_REQUESTED_KEY, 'true');
    return result;
  } catch (e) {
    console.warn('requestReadAccess failed:', e);
    return false;
  }
}

/** Clears the "access requested" flag — called when the user turns the feature off (see Settings). A later re-enable re-requests properly. */
export async function clearAccessRequestedFlag(): Promise<void> {
  await AsyncStorage.removeItem(ACCESS_REQUESTED_KEY);
}

export interface WorkoutBatch {
  workouts: WorkoutProxy[];
  newAnchor: string;
}

/**
 * One page of running workouts since `anchor` (null = from the
 * beginning — the caller is responsible for the "don't import history on
 * first sync" rule via `sinceDate`, see sync.ts). Never throws on
 * Android/web or if access was never requested — just returns nothing.
 */
export async function fetchWorkoutsSinceAnchor(anchor: string | null, sinceDate?: Date): Promise<WorkoutBatch> {
  if (!isAvailable() || !(await hasRequestedAccess())) return { workouts: [], newAnchor: anchor ?? '' };
  try {
    const result = await HealthKit.queryWorkoutSamplesWithAnchor({
      filter: {
        workoutActivityType: WorkoutActivityType.running,
        ...(sinceDate ? { date: { startDate: sinceDate } } : {}),
      },
      limit: 0,
      anchor: anchor ?? undefined,
    });
    return { workouts: [...result.workouts], newAnchor: result.newAnchor };
  } catch (e) {
    console.warn('fetchWorkoutsSinceAnchor failed:', e);
    return { workouts: [], newAnchor: anchor ?? '' };
  }
}

/**
 * Re-fetches one specific workout by UUID, independent of any anchor.
 * queryWorkoutSamplesWithAnchor's anchor is consuming — once a workout has
 * been returned once and the anchor advances past it, that same call will
 * never hand it back. This is how sync.ts re-checks a workout that was
 * waiting on its route on a prior sync, without needing to hold the
 * anchor back for it (see sync.ts's "pending route" pass).
 */
export async function fetchWorkoutByUuid(uuid: string): Promise<WorkoutProxy | null> {
  if (!isAvailable() || !(await hasRequestedAccess())) return null;
  try {
    const results = await HealthKit.queryWorkoutSamples({ filter: { uuid }, limit: 1 });
    return results[0] ?? null;
  } catch (e) {
    console.warn('fetchWorkoutByUuid failed:', e);
    return null;
  }
}

/** A workout's route(s) — can be empty if HealthKit hasn't attached the route yet; see convert.ts's decideRouteOutcome for the retry policy. */
export async function getWorkoutRoutes(workout: WorkoutProxy): Promise<WorkoutRoute[]> {
  if (!isAvailable()) return [];
  try {
    return [...(await workout.getWorkoutRoutes())];
  } catch (e) {
    console.warn('getWorkoutRoutes failed:', e);
    return [];
  }
}

export interface HeartRateStats {
  avgHr: number | null;
  maxHr: number | null;
}

export async function getHeartRateStats(workout: WorkoutProxy): Promise<HeartRateStats> {
  if (!isAvailable()) return { avgHr: null, maxHr: null };
  try {
    const stats = await workout.getStatistic('HKQuantityTypeIdentifierHeartRate');
    return {
      avgHr: stats?.averageQuantity?.quantity != null ? Math.round(stats.averageQuantity.quantity) : null,
      maxHr: stats?.maximumQuantity?.quantity != null ? Math.round(stats.maximumQuantity.quantity) : null,
    };
  } catch (e) {
    console.warn('getHeartRateStats failed:', e);
    return { avgHr: null, maxHr: null };
  }
}

/** Meters — totalDistance's `quantity` is already in the unit HealthKit reports for distanceWalkingRunning (meters). Null if the workout has none. */
export function getTotalDistanceMeters(workout: WorkoutProxy): number | null {
  return workout.totalDistance?.quantity ?? null;
}

export function getDeviceName(workout: WorkoutProxy): string | null {
  return workout.device?.name ?? workout.device?.model ?? null;
}

export function getSourceName(workout: WorkoutProxy): string | null {
  return workout.sourceRevision?.source?.name ?? null;
}

export function getSourceBundleId(workout: WorkoutProxy): string | null {
  return workout.sourceRevision?.source?.bundleIdentifier ?? null;
}

export function isOwnBundleId(bundleId: string | null): boolean {
  return isOwnBundleWorkout(bundleId, OUR_BUNDLE_ID);
}

/**
 * Background delivery — enables iOS waking the app for new workouts. Per
 * Apple's docs (and this library's own notes) this needs no AppDelegate
 * change; the core pod hooks app-launch itself. Whether JS actually runs
 * reliably when iOS wakes the app this way still needs verifying on a
 * real device — the foreground sync (app open/resume) is the guaranteed
 * path regardless; see sync.ts.
 */
export function enableBackgroundSync(): Promise<boolean> {
  if (!isAvailable()) return Promise.resolve(false);
  return HealthKit.enableBackgroundDelivery(WorkoutTypeIdentifier, UpdateFrequency.immediate);
}

export interface WorkoutChangeSubscription {
  remove: () => void;
}

/** `onChange` is just a wake-up signal (HealthKit's observer queries never hand you the new data itself) — the caller re-runs the same sync, it doesn't get told what changed. */
export function subscribeToWorkoutChanges(onChange: () => void): WorkoutChangeSubscription {
  if (!isAvailable()) return { remove: () => {} };
  const sub = HealthKit.subscribeToChanges(WorkoutTypeIdentifier, () => onChange());
  return { remove: () => sub.remove() };
}
