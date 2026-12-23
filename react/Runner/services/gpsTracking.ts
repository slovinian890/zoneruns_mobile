/**
 * Decides what each GPS fix means for the run being recorded: real movement,
 * standing still, or noise. Pure logic, no native calls, so a whole run can be
 * replayed in a test (see __tests__/gpsTracking.test.ts).
 *
 * Fixes arrive about once a second whether or not the phone moves (see
 * liveLocation.ts), so "is this movement?" is decided here rather than by the
 * OS's distance filter, which reports nothing at all while someone stands still.
 *
 * Timestamps are only ever compared with other fixes, never with Date.now():
 * Android stamps fixes with satellite time, which can disagree with the phone's clock.
 */
import type { LocationObject } from 'expo-location';
import { distanceMeters } from './territoryService';

export interface LatLng {
  latitude: number;
  longitude: number;
}

/** Fixes worse than this (meters) are weak: they only count once they're clearly somewhere else. */
export const MAX_ROUTE_ACCURACY_M = 30;

/**
 * Between tall buildings or indoors a phone may never do better than this, so
 * weak fixes up to here are still used: to start from after WEAK_START_DELAY_MS
 * without a good one, and to keep measuring a run that has no good ones.
 */
export const MAX_WEAK_ACCURACY_M = 65;
export const WEAK_START_DELAY_MS = 10_000;

/** Smallest step (meters) that counts as movement — anything less is GPS jitter. */
export const MIN_STEP_M = 5;

/** The phone's own speed reading at or above this means it's really moving. */
export const MIN_MOVING_SPEED_MPS = 0.8;

/** Faster than this between two fixes is a GPS jump, not a person. */
export const MAX_SPEED_MPS = 30;

/**
 * claim_territory_from_run rejects routes under 8 points. Standing still keeps
 * adding the held position up to this many, so a run that never leaves the spot
 * can still claim the hex it's in, without a long stop bloating the route.
 */
export const MIN_ROUTE_POINTS = 10;

/** Rougher than this isn't worth moving the map dot for while better fixes are coming in. */
const MAX_DISPLAY_ACCURACY_M = 100;
const DISPLAY_STALE_MS = 10_000;

interface Anchor extends LatLng {
  accuracy: number | null;
  /** Timestamp of the last good fix that placed the runner here. */
  seenAt: number;
}

export interface TrackState {
  /** Last confirmed position; distance is measured from here. */
  anchor: Anchor | null;
  /** Timestamp of the first fix seen while looking for an anchor. */
  searchingSince: number | null;
  pointCount: number;
}

export interface TrackStep {
  state: TrackState;
  /** Point to append to the route, if any. */
  point: LatLng | null;
  addedMeters: number;
}

function isWeak(accuracy: number | null): boolean {
  return accuracy != null && accuracy > MAX_ROUTE_ACCURACY_M;
}

function anchorFrom(fix: LocationObject): Anchor {
  const { latitude, longitude, accuracy } = fix.coords;
  return { latitude, longitude, accuracy, seenAt: fix.timestamp };
}

/** iOS reports a negative accuracy when the coordinates aren't valid at all. */
export function isValidFix(fix: LocationObject): boolean {
  return fix.coords.accuracy == null || fix.coords.accuracy >= 0;
}

/** Starts a run at `seed` (the newest known fix), or waits for a good one if it's too rough. */
export function startTrack(seed: LocationObject | null): TrackState {
  if (!seed || !isValidFix(seed) || isWeak(seed.coords.accuracy)) {
    return { anchor: null, searchingSince: seed?.timestamp ?? null, pointCount: 0 };
  }
  return { anchor: anchorFrom(seed), searchingSince: null, pointCount: 1 };
}

/** After a pause: whatever ground was covered while paused must not count as distance. */
export function resumeTrack(state: TrackState): TrackState {
  return { ...state, anchor: null, searchingSince: null };
}

/** Expects fixes in time order (the caller drops duplicates and late arrivals). */
export function trackFix(state: TrackState, fix: LocationObject): TrackStep {
  const ignored: TrackStep = { state, point: null, addedMeters: 0 };
  if (!isValidFix(fix)) return ignored;

  const { latitude, longitude, accuracy, speed } = fix.coords;
  const { anchor } = state;
  const here: LatLng = { latitude, longitude };
  const weak = isWeak(accuracy);

  const moveTo = (addedMeters: number): TrackStep => ({
    state: { anchor: anchorFrom(fix), searchingSince: null, pointCount: state.pointCount + 1 },
    point: here,
    addedMeters,
  });

  if (!anchor) {
    const searchingSince = state.searchingSince ?? fix.timestamp;
    const waitedLongEnough = fix.timestamp - searchingSince >= WEAK_START_DELAY_MS;
    if (weak && !(waitedLongEnough && (accuracy ?? 0) <= MAX_WEAK_ACCURACY_M)) {
      return { ...ignored, state: { ...state, searchingSince } };
    }
    return moveTo(0);
  }

  const step = distanceMeters(anchor, here);
  // Measured against elapsed time, so a stretch without signal is accepted once
  // enough time has passed, instead of blocking distance for the rest of the run.
  const elapsedS = (fix.timestamp - anchor.seenAt) / 1000;
  const isJump = step - (accuracy ?? 0) > MAX_SPEED_MPS * elapsedS;

  // First good fix after a rough one: a shift within the rough one's error is
  // the position being corrected, not distance run.
  if (isWeak(anchor.accuracy) && !weak) return moveTo(isJump ? 0 : Math.max(0, step - (anchor.accuracy ?? 0)));

  const holdPosition = (seenAt: number): TrackStep => {
    const needsPoint = state.pointCount < MIN_ROUTE_POINTS;
    return {
      state: { ...state, anchor: { ...anchor, seenAt }, pointCount: state.pointCount + (needsPoint ? 1 : 0) },
      point: needsPoint ? { latitude: anchor.latitude, longitude: anchor.longitude } : null,
      addedMeters: 0,
    };
  };

  const moving = speed != null && speed >= MIN_MOVING_SPEED_MPS;

  if (weak) {
    const error = accuracy ?? 0;
    if (step <= error) return holdPosition(anchor.seenAt);
    // Without a speed reading to back it up, one error's worth of shift can still be noise.
    const isMovement = error <= MAX_WEAK_ACCURACY_M && (moving || step > 2 * error);
    return isMovement && !isJump ? moveTo(step) : ignored;
  }

  // Two fixes at rest can disagree by about their accuracy, so a rough fix needs
  // a bigger step to count — unless the phone's speed reading says it's moving.
  const minStep = moving ? MIN_STEP_M : Math.max(MIN_STEP_M, accuracy ?? 0);

  if (step < minStep) {
    if (!moving) return holdPosition(fix.timestamp);
    // Keep the detail in the route, but measure distance from the same anchor
    // so the short steps add up instead of being dropped one by one.
    return { state: { ...state, pointCount: state.pointCount + 1 }, point: here, addedMeters: 0 };
  }

  return isJump ? ignored : moveTo(step);
}

/**
 * Whether the map dot should move to this fix. Deliberately looser than the
 * route rules: a slightly rough dot beats one that looks frozen.
 */
export function shouldDisplayFix(fix: LocationObject, lastDisplayedAt: number | null): boolean {
  if (!isValidFix(fix)) return false;
  if ((fix.coords.accuracy ?? 0) <= MAX_DISPLAY_ACCURACY_M) return true;
  return lastDisplayedAt == null || fix.timestamp - lastDisplayedAt > DISPLAY_STALE_MS;
}
