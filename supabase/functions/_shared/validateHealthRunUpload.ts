// Garmin sync plan, Phase 2 — hand-written validation for import-health-run's
// request body (no zod: nothing else in supabase/functions uses a validation
// library, and this shape is small enough that a plain guard reads just as
// clearly). Separated from index.ts so it's testable without an HTTP server.
//
// "Reject anything else with 400" is read as: every field below must be
// present and well-typed, and the listed limits must hold. Unknown EXTRA
// keys on the body are ignored, not rejected — being strict about the
// fields this endpoint actually reads is the security-relevant part;
// closing the schema against forward-compatible extra fields isn't.

export interface HealthRunUploadPoint {
  lat: number;
  lon: number;
  t: number;
  alt?: number;
  acc?: number;
}

export interface HealthRunUpload {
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
  points: HealthRunUploadPoint[];
  /**
   * Best-effort reverse-geocoded start location, e.g. "Tivoli Park" — not
   * in the Phase 2 brief's upload shape, added here so attack_notifications
   * for an imported run's victims can say "near X" like a phone run's can
   * (see services/territoryService.ts's claimTerritoryFromRun). Optional:
   * defaults to null until Phase 3's client starts sending it.
   */
  placeLabel: string | null;
}

export const MAX_UPLOAD_POINTS = 20_000;
export const MAX_DURATION_SEC = 4 * 3600;
export const POINT_WINDOW_SLACK_SEC = 60;
/** Generous padding around the real -12..+14 UTC offset range. */
const MAX_UTC_OFFSET_SEC = 15 * 3600;
const MAX_TEXT_LEN = 2000;
const MAX_NAME_LEN = 200;

export type ValidationResult = { ok: true; value: HealthRunUpload } | { ok: false; error: string };

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isNullableFiniteNumber(v: unknown): v is number | null {
  return v === null || isFiniteNumber(v);
}

function isNullableString(v: unknown, maxLen: number): v is string | null {
  return v === null || (typeof v === "string" && v.length <= maxLen);
}

function validatePoint(p: unknown, index: number): string | null {
  if (typeof p !== "object" || p === null) return `points[${index}] is not an object`;
  const pt = p as Record<string, unknown>;
  if (!isFiniteNumber(pt.lat) || pt.lat < -90 || pt.lat > 90) return `points[${index}].lat is invalid`;
  if (!isFiniteNumber(pt.lon) || pt.lon < -180 || pt.lon > 180) return `points[${index}].lon is invalid`;
  if (!isFiniteNumber(pt.t) || pt.t < 0) return `points[${index}].t is invalid`;
  if (pt.alt !== undefined && !isFiniteNumber(pt.alt)) return `points[${index}].alt is invalid`;
  if (pt.acc !== undefined && (!isFiniteNumber(pt.acc) || pt.acc < 0)) return `points[${index}].acc is invalid`;
  return null;
}

/**
 * Validates and narrows an unknown JSON body to HealthRunUpload. Checks
 * shape/types/ranges and the three upload-level limits (point count,
 * duration, and each point falling inside [startedAtUtc, endedAtUtc] ±
 * POINT_WINDOW_SLACK_SEC) — NOT the Phase 1 sanity checks (too-few-points,
 * speed, accuracy), which are save-and-flag, not reject-the-request, and
 * live in importRun.ts instead.
 */
export function parseHealthRunUpload(body: unknown): ValidationResult {
  if (typeof body !== "object" || body === null) {
    return { ok: false, error: "body must be a JSON object" };
  }
  const b = body as Record<string, unknown>;

  if (typeof b.workoutUuid !== "string" || b.workoutUuid.length === 0 || b.workoutUuid.length > MAX_NAME_LEN) {
    return { ok: false, error: "workoutUuid must be a non-empty string" };
  }

  const startedMs = typeof b.startedAtUtc === "string" ? Date.parse(b.startedAtUtc) : NaN;
  if (Number.isNaN(startedMs)) return { ok: false, error: "startedAtUtc must be a valid ISO date string" };

  const endedMs = typeof b.endedAtUtc === "string" ? Date.parse(b.endedAtUtc) : NaN;
  if (Number.isNaN(endedMs)) return { ok: false, error: "endedAtUtc must be a valid ISO date string" };
  if (endedMs <= startedMs) return { ok: false, error: "endedAtUtc must be after startedAtUtc" };

  if (!isFiniteNumber(b.utcOffsetSeconds) || Math.abs(b.utcOffsetSeconds) > MAX_UTC_OFFSET_SEC) {
    return { ok: false, error: "utcOffsetSeconds is invalid" };
  }

  if (!isFiniteNumber(b.durationSec) || b.durationSec <= 0) {
    return { ok: false, error: "durationSec must be a positive number" };
  }
  if (b.durationSec > MAX_DURATION_SEC) {
    return { ok: false, error: `durationSec exceeds the ${MAX_DURATION_SEC / 3600}h limit` };
  }

  if (!isNullableFiniteNumber(b.distanceM) || (typeof b.distanceM === "number" && b.distanceM < 0)) {
    return { ok: false, error: "distanceM must be a non-negative number or null" };
  }
  if (!isNullableFiniteNumber(b.avgHr) || (typeof b.avgHr === "number" && (b.avgHr < 0 || b.avgHr > 300))) {
    return { ok: false, error: "avgHr must be a plausible heart rate or null" };
  }
  if (!isNullableFiniteNumber(b.maxHr) || (typeof b.maxHr === "number" && (b.maxHr < 0 || b.maxHr > 300))) {
    return { ok: false, error: "maxHr must be a plausible heart rate or null" };
  }
  if (!isNullableFiniteNumber(b.elevationGainM) || (typeof b.elevationGainM === "number" && b.elevationGainM < 0)) {
    return { ok: false, error: "elevationGainM must be a non-negative number or null" };
  }

  if (!isNullableString(b.description, MAX_TEXT_LEN)) return { ok: false, error: "description is invalid" };
  if (!isNullableString(b.deviceName, MAX_NAME_LEN)) return { ok: false, error: "deviceName is invalid" };
  if (!isNullableString(b.sourceName, MAX_NAME_LEN)) return { ok: false, error: "sourceName is invalid" };
  if (b.placeLabel !== undefined && !isNullableString(b.placeLabel, MAX_NAME_LEN)) {
    return { ok: false, error: "placeLabel is invalid" };
  }

  if (typeof b.claimTerritory !== "boolean") return { ok: false, error: "claimTerritory must be a boolean" };

  if (!Array.isArray(b.points)) return { ok: false, error: "points must be an array" };
  if (b.points.length > MAX_UPLOAD_POINTS) {
    return { ok: false, error: `points exceeds the ${MAX_UPLOAD_POINTS}-point limit` };
  }

  const windowStart = startedMs - POINT_WINDOW_SLACK_SEC * 1000;
  const windowEnd = endedMs + POINT_WINDOW_SLACK_SEC * 1000;

  for (let i = 0; i < b.points.length; i++) {
    const err = validatePoint(b.points[i], i);
    if (err) return { ok: false, error: err };
    const t = (b.points[i] as HealthRunUploadPoint).t;
    if (t < windowStart || t > windowEnd) {
      return { ok: false, error: `points[${i}].t falls outside the workout's time window` };
    }
  }

  return {
    ok: true,
    value: {
      workoutUuid: b.workoutUuid,
      startedAtUtc: b.startedAtUtc as string,
      endedAtUtc: b.endedAtUtc as string,
      utcOffsetSeconds: b.utcOffsetSeconds as number,
      durationSec: b.durationSec as number,
      distanceM: (b.distanceM as number | null) ?? null,
      avgHr: (b.avgHr as number | null) ?? null,
      maxHr: (b.maxHr as number | null) ?? null,
      elevationGainM: (b.elevationGainM as number | null) ?? null,
      description: (b.description as string | null) ?? null,
      claimTerritory: b.claimTerritory,
      deviceName: (b.deviceName as string | null) ?? null,
      sourceName: (b.sourceName as string | null) ?? null,
      points: b.points as HealthRunUploadPoint[],
      placeLabel: (b.placeLabel as string | null) ?? null,
    },
  };
}
