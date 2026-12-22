// Garmin sync plan, Phase 3 — pure conversion/decision logic for the Apple
// Health import pipeline. No HealthKit import here on purpose (see
// healthKitClient.ts): every function below takes plain data in and
// returns plain data out, so __tests__/convert.test.ts can cover all of
// it with fixtures, no native-module mocking required.

import type { HealthImportPoint, HealthRunUploadBody, RouteLike, RouteLocationLike } from './types';

/** "Fresh" cutoff for a workout with no route yet — see decideRouteOutcome. */
export const PENDING_ROUTE_GRACE_MS = 2 * 60 * 60 * 1000;

/**
 * Concatenates every route's locations and sorts by date. A workout with
 * no route (getWorkoutRoutes() returned []) is simply not something this
 * function ever sees — that's handled one level up by decideRouteOutcome.
 */
export function mergeAndSortRouteLocations(routes: readonly RouteLike[]): RouteLocationLike[] {
  const all = routes.flatMap((r) => r.locations);
  return [...all].sort((a, b) => a.date.getTime() - b.date.getTime());
}

/**
 * HealthKit's own `HKMetadataKeyIndoorWorkout` metadata flag. metadata is
 * loosely typed (AnyMap) by the library, so this reads defensively rather
 * than assuming a particular shape.
 */
export function isIndoorWorkout(metadata: Record<string, unknown> | null | undefined): boolean {
  return metadata?.HKMetadataKeyIndoorWorkout === true;
}

/** True if this workout was itself written by our own app (e.g. if ZoneRuns ever saves phone runs to Health) — never re-import our own data. */
export function isOwnBundleWorkout(sourceBundleIdentifier: string | null | undefined, ourBundleId: string): boolean {
  return !!sourceBundleIdentifier && sourceBundleIdentifier === ourBundleId;
}

export type RouteOutcome = 'process' | 'wait' | 'no_gps';

/**
 * Whether to process a workout now, keep waiting for its route (a route
 * can land in Health a little after the workout finishes), or give up and
 * mark it "no GPS". `graceMs` is a param (not a hidden default use) so
 * tests can exercise the boundary without faking the system clock.
 */
export function decideRouteOutcome(params: {
  hasRoute: boolean;
  workoutStartMs: number;
  nowMs: number;
  graceMs?: number;
}): RouteOutcome {
  if (params.hasRoute) return 'process';
  const age = params.nowMs - params.workoutStartMs;
  return age < (params.graceMs ?? PENDING_ROUTE_GRACE_MS) ? 'wait' : 'no_gps';
}

/** -new Date(startedAtUtc).getTimezoneOffset() * 60 as its own named step, so toUploadPayload's callers can't get the sign backwards. */
export function utcOffsetSecondsAt(date: Date): number {
  return -date.getTimezoneOffset() * 60;
}

export interface ToUploadPayloadParams {
  workoutUuid: string;
  startDate: Date;
  endDate: Date;
  /** Meters, from totalDistance?.quantity (already unit-converted by the caller). */
  distanceM: number | null;
  avgHr: number | null;
  maxHr: number | null;
  /** Meters. HealthKit doesn't give a single "elevation gain" on the workout itself in this flow — left to the caller to derive (e.g. from route altitudes) or pass null. */
  elevationGainM: number | null;
  deviceName: string | null;
  sourceName: string | null;
  locations: readonly RouteLocationLike[];
  description: string;
  claimTerritory: boolean;
  placeLabel: string | null;
}

/** Converts HealthKit-shaped data into exactly the body import-health-run expects. */
export function toUploadPayload(p: ToUploadPayloadParams): HealthRunUploadBody {
  const points: HealthImportPoint[] = p.locations.map((loc) => ({
    lat: loc.latitude,
    lon: loc.longitude,
    t: loc.date.getTime(),
    alt: loc.altitude,
    acc: loc.horizontalAccuracy,
  }));

  return {
    workoutUuid: p.workoutUuid,
    startedAtUtc: p.startDate.toISOString(),
    endedAtUtc: p.endDate.toISOString(),
    utcOffsetSeconds: utcOffsetSecondsAt(p.startDate),
    durationSec: Math.round((p.endDate.getTime() - p.startDate.getTime()) / 1000),
    distanceM: p.distanceM,
    avgHr: p.avgHr,
    maxHr: p.maxHr,
    elevationGainM: p.elevationGainM,
    description: p.description.trim().length > 0 ? p.description.trim() : null,
    claimTerritory: p.claimTerritory,
    deviceName: p.deviceName,
    sourceName: p.sourceName,
    points,
    placeLabel: p.placeLabel,
  };
}

/**
 * The review popup's default for "Count for territory" — Yes if the loop
 * looks closed and the run is recent, otherwise No-and-disabled with a
 * reason. Mirrors the phone flow's isLoopReady (services/territoryService.ts)
 * at the gap-distance check; the age check is specific to imported runs (see
 * migrations/028_external_runs.sql's 7-day rule), and the daily limit is the
 * same one phone runs have (migrations/035_competitive_runs.sql).
 */
export interface ClaimDefaultParams {
  gapMeters: number | null;
  startedAtUtc: string;
  nowUtc: string;
  /** No competitive runs left on the run's own day. */
  dailyLimitReached: boolean;
  loopCloseThresholdM?: number;
  maxAgeDays?: number;
}

export interface ClaimDefaultResult {
  defaultChoice: boolean;
  /** Set only when defaultChoice is false and the user shouldn't be able to override it (brief: "disabled with the reason"). */
  disabledReason?: string;
}

const DEFAULT_LOOP_CLOSE_THRESHOLD_M = 40;
const DEFAULT_MAX_AGE_DAYS = 7;

export function decideDefaultClaimChoice(params: ClaimDefaultParams): ClaimDefaultResult {
  const loopThreshold = params.loopCloseThresholdM ?? DEFAULT_LOOP_CLOSE_THRESHOLD_M;
  const maxAgeDays = params.maxAgeDays ?? DEFAULT_MAX_AGE_DAYS;

  if (params.dailyLimitReached) {
    return { defaultChoice: false, disabledReason: 'No competitive runs left that day' };
  }

  const ageMs = new Date(params.nowUtc).getTime() - new Date(params.startedAtUtc).getTime();
  const ageDays = ageMs / (24 * 60 * 60 * 1000);
  if (ageDays > maxAgeDays) {
    return { defaultChoice: false, disabledReason: `Older than ${maxAgeDays} days` };
  }

  if (params.gapMeters == null || params.gapMeters > loopThreshold) {
    const gapLabel = params.gapMeters != null ? `${Math.round(params.gapMeters)} m` : 'unknown';
    return { defaultChoice: false, disabledReason: `Loop not closed, gap ${gapLabel}` };
  }

  return { defaultChoice: true };
}
