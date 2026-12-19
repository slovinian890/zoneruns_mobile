// Garmin sync plan, Phase 3 — the local review queue: workouts HealthKit
// has found but the user hasn't posted or discarded yet, plus the anchor
// and handled-UUID bookkeeping that keep a sync from ever offering (or
// re-importing) the same workout twice.
//
// All of this is per-Supabase-user (keyed by userId), per the brief —
// AsyncStorage persists across app restarts but isn't itself tied to
// which account is signed in, so every key below is namespaced.

import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PendingRouteWorkout, PendingWatchRun } from './types';

const queueKey = (userId: string) => `@runner:pendingWatchRuns:${userId}`;
const handledKey = (userId: string) => `@runner:handledWatchWorkouts:${userId}`;
const anchorKey = (userId: string) => `@runner:healthAnchor:${userId}`;
const pendingRouteKey = (userId: string) => `@runner:pendingRouteWorkouts:${userId}`;

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch (e) {
    console.warn(`healthImport/queue: failed to read ${key}:`, e);
    return fallback;
  }
}

// ── Review queue ──

export async function getQueue(userId: string): Promise<PendingWatchRun[]> {
  return readJson(queueKey(userId), []);
}

/** Oldest-queued-first — "1 of 3" in the review popup always means the oldest run. Pure, so it's unit-testable without AsyncStorage. */
export function oldestFirst(queue: readonly PendingWatchRun[]): PendingWatchRun[] {
  return [...queue].sort((a, b) => new Date(a.queuedAtUtc).getTime() - new Date(b.queuedAtUtc).getTime());
}

/** No-ops if this workout is already queued — a run is never offered twice, even if a sync somehow runs the same workout through fetchNewRuns again before the anchor advances. */
export async function enqueueRun(userId: string, run: PendingWatchRun): Promise<void> {
  const queue = await getQueue(userId);
  if (queue.some((r) => r.workoutUuid === run.workoutUuid)) return;
  await AsyncStorage.setItem(queueKey(userId), JSON.stringify([...queue, run]));
}

/** Saves the user's in-progress description/claim choice immediately, so Later or a killed app never loses it (brief: "keep the run in the queue with the user's description and choice saved"). */
export async function updateQueuedRun(
  userId: string,
  workoutUuid: string,
  patch: Partial<Pick<PendingWatchRun, 'description' | 'claimTerritory' | 'lastUploadError'>>,
): Promise<void> {
  const queue = await getQueue(userId);
  const idx = queue.findIndex((r) => r.workoutUuid === workoutUuid);
  if (idx === -1) return;
  const next = [...queue];
  next[idx] = { ...next[idx], ...patch };
  await AsyncStorage.setItem(queueKey(userId), JSON.stringify(next));
}

/** Call after a successful Post or a confirmed Discard — also mark the UUID handled (see markHandled) so a later sync can't re-queue it. */
export async function removeFromQueue(userId: string, workoutUuid: string): Promise<void> {
  const queue = await getQueue(userId);
  const next = queue.filter((r) => r.workoutUuid !== workoutUuid);
  await AsyncStorage.setItem(queueKey(userId), JSON.stringify(next));
}

// ── Handled set: posted or discarded, never offer again ──

export async function getHandledSet(userId: string): Promise<Set<string>> {
  const arr = await readJson<string[]>(handledKey(userId), []);
  return new Set(arr);
}

export async function markHandled(userId: string, workoutUuid: string): Promise<void> {
  const set = await getHandledSet(userId);
  set.add(workoutUuid);
  await AsyncStorage.setItem(handledKey(userId), JSON.stringify([...set]));
}

// ── Anchor: queryWorkoutSamplesWithAnchor's incremental-sync cursor ──

export async function getAnchor(userId: string): Promise<string | null> {
  return AsyncStorage.getItem(anchorKey(userId));
}

/** Only call once every run in the batch is safely enqueued — advancing the anchor before that would skip a run if the app died mid-batch. */
export async function setAnchor(userId: string, anchor: string): Promise<void> {
  if (!anchor) return;
  await AsyncStorage.setItem(anchorKey(userId), anchor);
}

// ── Pending-route retry list (brief: workouts whose route hasn't landed yet) ──

export async function getPendingRouteWorkouts(userId: string): Promise<PendingRouteWorkout[]> {
  return readJson(pendingRouteKey(userId), []);
}

export async function setPendingRouteWorkouts(userId: string, list: readonly PendingRouteWorkout[]): Promise<void> {
  await AsyncStorage.setItem(pendingRouteKey(userId), JSON.stringify(list));
}

// ── Turning the feature off (brief: "clears the anchor and empties the review queue") ──

export async function clearAllForUser(userId: string): Promise<void> {
  await AsyncStorage.multiRemove([queueKey(userId), handledKey(userId), anchorKey(userId), pendingRouteKey(userId)]);
}
