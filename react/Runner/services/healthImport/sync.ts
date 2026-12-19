// Garmin sync plan, Phase 3 — the sync pass. Fills the local review queue
// only; nothing is uploaded here (uploading happens from the review popup
// when the user presses Post — see the post-run-modal refactor).
//
// Design note on the anchor (read before changing this file):
// queryWorkoutSamplesWithAnchor's anchor is CONSUMING — once a workout has
// been handed back for a given anchor and the anchor advances past it,
// that same incremental query will never return it again, ever. That's a
// problem for "a route-less fresh workout gets retried on the next sync"
// (brief), since naively holding the anchor back would also block every
// OTHER workout in the batch from ever being seen again.
//
// So the anchor always advances past everything in each batch. A workout
// still waiting on its route is tracked separately in the pendingRoute
// list (queue.ts) and re-checked on each sync via fetchWorkoutByUuid — a
// direct, non-anchor, per-UUID query — not by expecting the anchor to
// hand it back.

import * as queue from './queue';
import * as hk from './healthKitClient';
import { decideRouteOutcome, isIndoorWorkout, mergeAndSortRouteLocations, toUploadPayload } from './convert';
import type { PendingRouteWorkout, PendingWatchRun } from './types';

const FIRST_SYNC_LOOKBACK_DAYS = 7;

let syncInFlight = false;

export interface SyncResult {
  ran: boolean;
  newlyQueued: number;
}

/**
 * The single entry point for every sync trigger (app start, foreground
 * resume, and the background-delivery observer — see healthKitClient.ts).
 * A lock so two syncs (e.g. a foreground resume racing a background wake)
 * never run at once; a sync that finds the lock held simply no-ops rather
 * than queuing or waiting, since the in-flight one will cover the same
 * ground.
 */
export async function syncNow(userId: string): Promise<SyncResult> {
  // Both checked-and-set synchronously, with no `await` between the check
  // and the set — otherwise two calls arriving close together can both
  // pass `if (syncInFlight)` before either one sets it, exactly the kind
  // of race this lock exists to prevent. isAvailable() is synchronous,
  // which is what makes this safe; hasRequestedAccess() (a real async
  // storage read) only runs after the lock is already held, below.
  if (syncInFlight) return { ran: false, newlyQueued: 0 };
  if (!hk.isAvailable()) return { ran: false, newlyQueued: 0 };
  syncInFlight = true;

  try {
    if (!(await hk.hasRequestedAccess())) return { ran: false, newlyQueued: 0 };
    return await runSyncPass(userId);
  } finally {
    syncInFlight = false;
  }
}

async function runSyncPass(userId: string): Promise<SyncResult> {
  const anchor = await queue.getAnchor(userId);
  const isFirstSync = anchor == null;
  // "First sync: don't import history" — every later sync has an anchor
  // already, so this date filter only ever applies once per device.
  const sinceDate = isFirstSync ? new Date(Date.now() - FIRST_SYNC_LOOKBACK_DAYS * 24 * 60 * 60 * 1000) : undefined;

  const { workouts, newAnchor } = await hk.fetchWorkoutsSinceAnchor(anchor, sinceDate);
  const handled = await queue.getHandledSet(userId);
  const nowMs = Date.now();
  const stillPendingRoute: PendingRouteWorkout[] = [];
  let newlyQueued = 0;

  for (const workout of workouts) {
    if (handled.has(workout.uuid)) continue; // defensive — shouldn't occur given the anchor, but never re-offer a handled uuid
    if (hk.isOwnBundleId(hk.getSourceBundleId(workout))) continue; // never re-import something ZoneRuns itself wrote to Health
    if (isIndoorWorkout(workout.metadata)) continue;

    const routes = await hk.getWorkoutRoutes(workout);
    const outcome = decideRouteOutcome({ hasRoute: routes.length > 0, workoutStartMs: workout.startDate.getTime(), nowMs });

    if (outcome === 'wait') {
      stillPendingRoute.push({
        workoutUuid: workout.uuid,
        startedAtUtc: workout.startDate.toISOString(),
        firstSeenAtUtc: new Date().toISOString(),
      });
      continue;
    }
    if (outcome === 'no_gps') {
      await queue.markHandled(userId, workout.uuid);
      continue;
    }

    await enqueueFromWorkout(userId, workout, routes);
    newlyQueued++;
  }

  // Every workout in this batch has now been either queued, skipped, or
  // parked in stillPendingRoute (independently retried below) — safe to
  // advance the anchor regardless of outcome.
  await queue.setAnchor(userId, newAnchor);

  // Re-check workouts that were already waiting on a route from an
  // earlier sync — via direct per-UUID fetches, since the anchor will
  // never hand these back a second time.
  const previouslyPending = await queue.getPendingRouteWorkouts(userId);
  for (const pending of previouslyPending) {
    if (handled.has(pending.workoutUuid)) continue;

    const workout = await hk.fetchWorkoutByUuid(pending.workoutUuid);
    if (!workout) {
      stillPendingRoute.push(pending); // couldn't refetch (deleted? transient error?) — keep waiting rather than silently drop it
      continue;
    }

    const routes = await hk.getWorkoutRoutes(workout);
    const outcome = decideRouteOutcome({ hasRoute: routes.length > 0, workoutStartMs: new Date(pending.startedAtUtc).getTime(), nowMs });

    if (outcome === 'wait') {
      stillPendingRoute.push(pending);
      continue;
    }
    if (outcome === 'no_gps') {
      await queue.markHandled(userId, pending.workoutUuid);
      continue;
    }

    await enqueueFromWorkout(userId, workout, routes);
    newlyQueued++;
  }

  await queue.setPendingRouteWorkouts(userId, stillPendingRoute);

  return { ran: true, newlyQueued };
}

async function enqueueFromWorkout(userId: string, workout: hk.WorkoutProxy, routes: hk.WorkoutRoute[]): Promise<void> {
  const locations = mergeAndSortRouteLocations(routes);
  const hr = await hk.getHeartRateStats(workout);

  // Reuses the exact same converter the review popup will eventually call
  // again at Post time with the user's real description/claimTerritory —
  // description/claimTerritory/placeLabel here are just placeholders for
  // the fields only the queue (not the upload) needs right now; everything
  // else (points, durationSec, utcOffsetSeconds, ...) is the real,
  // final-form value, computed once, here, and never re-derived.
  const payload = toUploadPayload({
    workoutUuid: workout.uuid,
    startDate: workout.startDate,
    endDate: workout.endDate,
    distanceM: hk.getTotalDistanceMeters(workout),
    avgHr: hr.avgHr,
    maxHr: hr.maxHr,
    // HealthKit doesn't surface a single "elevation gain" statistic on the
    // workout object itself in this flow; left null rather than guessed
    // from route altitudes, which would need slope-noise filtering to be
    // trustworthy. Can be added later as its own pure, testable helper.
    elevationGainM: null,
    deviceName: hk.getDeviceName(workout),
    sourceName: hk.getSourceName(workout),
    locations,
    description: '',
    claimTerritory: true,
    placeLabel: null,
  });

  const run: PendingWatchRun = {
    workoutUuid: payload.workoutUuid,
    startedAtUtc: payload.startedAtUtc,
    endedAtUtc: payload.endedAtUtc,
    utcOffsetSeconds: payload.utcOffsetSeconds,
    durationSec: payload.durationSec,
    distanceM: payload.distanceM,
    avgHr: payload.avgHr,
    maxHr: payload.maxHr,
    elevationGainM: payload.elevationGainM,
    deviceName: payload.deviceName,
    sourceName: payload.sourceName,
    points: payload.points,
    queuedAtUtc: new Date().toISOString(),
    description: '',
    // The review popup computes the real default (decideDefaultClaimChoice,
    // using the gap/age/already-claimed-today facts it has at render time)
    // before the user ever sees it — true here is just an inert
    // placeholder matching decideDefaultClaimChoice's only non-disabled
    // outcome anyway, never shown to the user as a real decision.
    claimTerritory: true,
  };

  await queue.enqueueRun(userId, run);
}
