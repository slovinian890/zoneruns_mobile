// Garmin sync plan, Phase 3 — shared types for the Apple Health import
// feature. Deliberately library-free (no import of
// @kingstinct/react-native-healthkit here) so convert.ts and its Jest
// tests never need to mock a native module — see healthKitClient.ts for
// the one file that actually talks to the library.

/** One GPS fix in the shape convert.ts and the upload payload use. */
export interface HealthImportPoint {
  lat: number;
  lon: number;
  /** Epoch ms. */
  t: number;
  alt?: number;
  acc?: number;
}

/**
 * Structurally matches @kingstinct/react-native-healthkit's
 * WorkoutRouteLocation (date/latitude/longitude/altitude/horizontalAccuracy/
 * speed/course/distance/speedAccuracy/verticalAccuracy) closely enough that
 * a real one satisfies this type with no adapter — only the fields
 * mergeAndSortRouteLocations/toUploadPayload actually read are listed.
 */
export interface RouteLocationLike {
  readonly date: Date;
  readonly latitude: number;
  readonly longitude: number;
  readonly altitude?: number;
  readonly horizontalAccuracy?: number;
}

export interface RouteLike {
  readonly locations: readonly RouteLocationLike[];
}

/**
 * Mirrors supabase/functions/_shared/validateHealthRunUpload.ts's
 * HealthRunUpload exactly — this is the body import-health-run expects.
 * Keep the two in sync; they can't share a literal import (one's a Deno
 * edge function, the other an RN app).
 */
export interface HealthRunUploadBody {
  workoutUuid: string;
  startedAtUtc: string;
  endedAtUtc: string;
  utcOffsetSeconds: number;
  durationSec: number;
  distanceM: number | null;
  avgHr: number | null;
  maxHr: number | null;
  elevationGainM: number | null;
  description: string | null;
  claimTerritory: boolean;
  deviceName: string | null;
  sourceName: string | null;
  points: HealthImportPoint[];
  placeLabel: string | null;
}

/**
 * One workout sitting in the local review queue. The HealthKit-derived
 * fields (everything except description/claimTerritory/queuedAtUtc) never
 * change once queued; description and claimTerritory are the user's
 * in-progress choices in the review popup, persisted immediately so
 * pressing Later or killing the app doesn't lose them (see queue.ts's
 * updateQueuedRun).
 */
export interface PendingWatchRun {
  workoutUuid: string;
  startedAtUtc: string;
  endedAtUtc: string;
  utcOffsetSeconds: number;
  durationSec: number;
  distanceM: number | null;
  avgHr: number | null;
  maxHr: number | null;
  elevationGainM: number | null;
  deviceName: string | null;
  sourceName: string | null;
  points: HealthImportPoint[];
  /** When this run entered the local queue — the ordering key ("1 of 3", oldest first). */
  queuedAtUtc: string;
  /** The caption the user has typed so far in the review popup, if any. */
  description: string;
  /** The user's current "Count for territory" choice. Defaulted when first queued — see decideDefaultClaimChoice. */
  claimTerritory: boolean;
  /** Set once an upload attempt fails, so the UI can show "will retry" instead of silently looking idle. */
  lastUploadError?: string;
}

/** A workout HealthKit has recorded but whose route hasn't appeared yet. Retried on each sync until GRACE_MS elapses — see decideRouteOutcome. */
export interface PendingRouteWorkout {
  workoutUuid: string;
  /** ISO, used to compute age against "now" on each retry. */
  startedAtUtc: string;
  firstSeenAtUtc: string;
}
