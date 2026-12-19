// Garmin sync plan, Phase 1 — the shared core both the Apple Health upload
// endpoint (Phase 2, import-health-run) and any future Garmin push handler
// call to turn a third-party workout into a public.runs row and, if the
// caller asked for it, a territory claim.
//
// Nothing in here is Apple-Health-specific — it only knows about
// "an external run with GPS points". The edge function is responsible for
// validating its own upload shape and turning it into ImportExternalRunInput.
//
// Pure helpers (filterByAccuracy, downsamplePoints, hasSpeedViolation,
// sumDistanceM, secondsToInterval, calculatePace, pointsToCoordinates,
// localDateAndTime) are exported separately so importRun.test.ts can cover
// them without touching a real database.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

// ============================================
// TYPES
// ============================================

export type ExternalRunSource = "garmin" | "fit_import" | "apple_health";

/** One GPS fix. `t` is epoch ms, matching HealthRunUpload's point shape (Phase 2). */
export interface ImportPoint {
  lat: number;
  lon: number;
  t: number;
  alt?: number;
  /** Horizontal accuracy in meters, when the source reports it. */
  acc?: number;
}

export interface ImportExternalRunInput {
  userId: string;
  source: ExternalRunSource;
  /** HKWorkout UUID, Garmin activity id, etc. Unique per (userId, source). */
  externalId: string;
  /** ISO 8601, UTC. */
  startedAtUtc: string;
  /** The device's UTC offset at the run's start, in seconds (e.g. -new Date(start).getTimezoneOffset() * 60). */
  utcOffsetSeconds: number;
  durationSec: number;
  /** Total distance in meters. Null/omitted falls back to summing the GPS points. */
  distanceM?: number | null;
  points: ImportPoint[];
  avgHr?: number | null;
  maxHr?: number | null;
  elevationGainM?: number | null;
  /** e.g. "Apple Watch Series 9". Stored as-is in runs.device_name. */
  deviceName?: string | null;
  title?: string | null;
  /** From the end-of-run popup's caption field. Stored in runs.notes. */
  description?: string | null;
  /** Best-effort reverse-geocoded start location, for attack_notifications. */
  placeLabel?: string | null;
  /** The user's "Count for territory" choice from the review popup. */
  claimTerritory: boolean;
}

/**
 * Shaped to be a superset of ClaimTerritoryResult (services/supabase.ts) so
 * the app's existing post-run result UI can read this object directly,
 * plus the status/runId/zonesClaimed fields the edge function's own
 * response (Phase 2) needs.
 */
export interface ImportRunResult {
  runId: string;
  status: "claimed" | "not_claimed" | "declined" | "duplicate" | "already_imported";
  reason?: string;
  zonesClaimed?: number;
  // ── Mirrors ClaimTerritoryResult ──
  success?: boolean;
  claim_mode?: "loop" | "path";
  claimed_hex_count?: number;
  claimed_area_m2?: number;
  weakened_count?: number;
  neutralized_count?: number;
  bounty_earned?: number;
  total_area_m2?: number;
  stolen?: { user_id: string; area_m2: number; zones_lost: number }[];
  night_bonus?: boolean;
  ghost_active?: boolean;
}

// ============================================
// PURE HELPERS
// ============================================

export const MAX_HORIZONTAL_ACCURACY_M = 50;
export const MAX_SPEED_KMH = 30;
export const MIN_POINTS = 8;
export const DOWNSAMPLE_MIN_INTERVAL_SEC = 4;
export const DOWNSAMPLE_MIN_DISTANCE_M = 5;
export const CLAIM_MAX_AGE_DAYS = 7;

/** Haversine, meters. Mirrors services/territoryService.ts's distanceMeters — keep in sync. */
export function haversineMeters(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lon - a.lon) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

/** Drops points with reported horizontal accuracy worse than maxAccM. Points with no `acc` reported pass through. */
export function filterByAccuracy(points: ImportPoint[], maxAccM: number = MAX_HORIZONTAL_ACCURACY_M): ImportPoint[] {
  return points.filter((p) => p.acc == null || p.acc <= maxAccM);
}

/**
 * True if any consecutive pair implies ground speed over maxKmh — the
 * "car speed" guard. Segments with zero/negative elapsed time (duplicate
 * or out-of-order timestamps) are ignored rather than treated as infinite
 * speed, since that's a data-quality artifact, not evidence of a vehicle.
 */
export function hasSpeedViolation(points: ImportPoint[], maxKmh: number = MAX_SPEED_KMH): boolean {
  const maxMps = (maxKmh * 1000) / 3600;
  for (let i = 1; i < points.length; i++) {
    const dtSec = (points[i].t - points[i - 1].t) / 1000;
    if (dtSec <= 0) continue;
    const distM = haversineMeters(
      { lat: points[i - 1].lat, lon: points[i - 1].lon },
      { lat: points[i].lat, lon: points[i].lon },
    );
    if (distM / dtSec > maxMps) return true;
  }
  return false;
}

/** Total path distance in meters, summing consecutive-point haversine distances. */
export function sumDistanceM(points: ImportPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineMeters(
      { lat: points[i - 1].lat, lon: points[i - 1].lon },
      { lat: points[i].lat, lon: points[i].lon },
    );
  }
  return total;
}

/**
 * Thins a dense GPS track down to roughly one point every 3–5 seconds or
 * 5 meters, whichever comes first — so a fast segment still keeps enough
 * points to look like running, and a slow/standing-still segment doesn't
 * balloon the stored route. Always keeps the first and last point (the
 * loop-closure check needs the true final fix).
 */
export function downsamplePoints(
  points: ImportPoint[],
  opts: { minIntervalSec?: number; minDistanceM?: number } = {},
): ImportPoint[] {
  const minIntervalSec = opts.minIntervalSec ?? DOWNSAMPLE_MIN_INTERVAL_SEC;
  const minDistanceM = opts.minDistanceM ?? DOWNSAMPLE_MIN_DISTANCE_M;
  if (points.length <= 2) return points;

  const kept: ImportPoint[] = [points[0]];
  let last = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const pt = points[i];
    const dtSec = (pt.t - last.t) / 1000;
    const distM = haversineMeters({ lat: last.lat, lon: last.lon }, { lat: pt.lat, lon: pt.lon });
    if (dtSec >= minIntervalSec || distM >= minDistanceM) {
      kept.push(pt);
      last = pt;
    }
  }
  kept.push(points[points.length - 1]);
  return kept;
}

/** Matches the shape runsService.ts/ustaviTek actually persists: lat/lon only, nothing else. */
export function pointsToCoordinates(points: ImportPoint[]): { latitude: number; longitude: number }[] {
  return points.map((p) => ({ latitude: p.lat, longitude: p.lon }));
}

/** Mirrors services/runsService.ts's secondsToInterval — keep in sync (can't cross-import between the RN app and a Deno edge function). */
export function secondsToInterval(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  return `${hours}:${minutes.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}

/** Mirrors services/runsService.ts's calculatePace — keep in sync. */
export function calculatePace(distanceKm: number, durationSeconds: number): string {
  if (distanceKm <= 0 || durationSeconds <= 0) return "0:00";
  const paceSeconds = durationSeconds / distanceKm;
  const minutes = Math.floor(paceSeconds / 60);
  const seconds = Math.floor(paceSeconds % 60);
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

/**
 * The local wall-clock date/time of `startedAtUtc` at the device's
 * utcOffsetSeconds — matches how the phone writes run_date/run_time from
 * its own local clock (see app/(tabs)/index.tsx's ustaviTek). Implemented
 * by shifting the instant by the offset and reading UTC getters off the
 * result, which avoids depending on the server process's own time zone.
 */
export function localDateAndTime(startedAtUtc: string, utcOffsetSeconds: number): { runDate: string; runTime: string } {
  const shifted = new Date(new Date(startedAtUtc).getTime() + utcOffsetSeconds * 1000);
  const runDate = shifted.toISOString().slice(0, 10);
  const runTime = shifted.toISOString().slice(11, 19);
  return { runDate, runTime };
}

// ============================================
// MAIN ENTRY POINT
// ============================================

/**
 * Converts, sanity-checks, saves, and (if asked) claims one external
 * workout. Always safe to call twice with the same (userId, source,
 * externalId): the second call returns `already_imported` and touches
 * nothing. Never throws for an expected outcome — only for unexpected
 * DB/infra failures, which the caller (the edge function) should turn
 * into a 500.
 */
export async function importExternalRun(
  db: SupabaseClient,
  input: ImportExternalRunInput,
): Promise<ImportRunResult> {
  const { userId, source, externalId, claimTerritory } = input;

  // ── Idempotency: already imported? ──
  const existing = await db
    .from("runs")
    .select("id")
    .eq("user_id", userId)
    .eq("source", source)
    .eq("external_id", externalId)
    .maybeSingle();

  if (existing.error) throw existing.error;
  if (existing.data) {
    return { runId: existing.data.id, status: "already_imported" };
  }

  // ── Convert points ──
  const accurate = filterByAccuracy(input.points);
  const speedViolation = hasSpeedViolation(accurate);
  const tooFewPoints = accurate.length < MIN_POINTS;
  const stored = downsamplePoints(accurate);

  const distanceM = input.distanceM != null && input.distanceM > 0 ? input.distanceM : sumDistanceM(accurate);
  const distanceKm = Math.round((distanceM / 1000) * 100) / 100;
  const { runDate, runTime } = localDateAndTime(input.startedAtUtc, input.utcOffsetSeconds);

  const routeData = {
    coordinates: pointsToCoordinates(stored),
    startLocation: stored[0] ? { latitude: stored[0].lat, longitude: stored[0].lon } : undefined,
    endLocation: stored.length
      ? { latitude: stored[stored.length - 1].lat, longitude: stored[stored.length - 1].lon }
      : undefined,
  };

  // ── Overlap guard: same run already recorded by another source? ──
  const overlap = await db.rpc("find_overlapping_run", {
    p_user_id: userId,
    p_started_at: input.startedAtUtc,
    p_duration_sec: input.durationSec,
  });
  if (overlap.error) throw overlap.error;
  const duplicateOfRunId: string | null = overlap.data ?? null;

  let claimSkippedReason: string | null = null;
  if (duplicateOfRunId) {
    claimSkippedReason = "duplicate";
  } else if (!claimTerritory) {
    claimSkippedReason = "user_declined";
  } else if (tooFewPoints) {
    claimSkippedReason = "too_few_points";
  } else if (speedViolation) {
    claimSkippedReason = "speed";
  }

  const willAttemptClaim = claimTerritory && !duplicateOfRunId && !tooFewPoints && !speedViolation;

  // ── Insert (idempotent against a concurrent duplicate call racing us) ──
  const insertResult = await db
    .from("runs")
    .insert({
      user_id: userId,
      source,
      external_id: externalId,
      title: input.title ?? null,
      notes: input.description ?? null,
      run_date: runDate,
      run_time: runTime,
      started_at: input.startedAtUtc,
      distance_km: distanceKm,
      duration: secondsToInterval(input.durationSec),
      pace: calculatePace(distanceKm, input.durationSec),
      avg_heart_rate: input.avgHr ?? null,
      max_heart_rate: input.maxHr ?? null,
      elevation_m: input.elevationGainM != null ? Math.round(input.elevationGainM) : null,
      device_name: input.deviceName ?? null,
      route_data: routeData,
      duplicate_of: duplicateOfRunId,
      claim_skipped_reason: claimSkippedReason,
    })
    .select("id")
    .single();

  if (insertResult.error) {
    // Lost a race against a concurrent call importing the same workout —
    // the partial unique index on (user_id, source, external_id) caught
    // it. Treat exactly like the pre-check above.
    if (insertResult.error.code === "23505") {
      const raced = await db
        .from("runs")
        .select("id")
        .eq("user_id", userId)
        .eq("source", source)
        .eq("external_id", externalId)
        .single();
      if (raced.error) throw raced.error;
      return { runId: raced.data.id, status: "already_imported" };
    }
    throw insertResult.error;
  }

  const runId: string = insertResult.data.id;

  if (!willAttemptClaim) {
    return {
      runId,
      status: duplicateOfRunId ? "duplicate" : claimTerritory ? "not_claimed" : "declined",
      reason: claimSkippedReason ?? undefined,
      zonesClaimed: 0,
      success: false,
    };
  }

  const claim = await db.rpc("claim_territory_for_user", {
    p_run_id: runId,
    p_user_id: userId,
    p_place_label: input.placeLabel ?? null,
  });
  if (claim.error) throw claim.error;

  const result = (claim.data ?? { success: false }) as Omit<ImportRunResult, "runId" | "status" | "zonesClaimed">;

  if (!result.success) {
    await db.from("runs").update({ claim_skipped_reason: result.reason ?? "unknown" }).eq("id", runId);
  }

  return {
    ...result,
    runId,
    status: result.success ? "claimed" : "not_claimed",
    zonesClaimed: result.claimed_hex_count ?? 0,
  };
}
