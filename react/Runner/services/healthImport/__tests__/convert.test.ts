import {
  mergeAndSortRouteLocations,
  isIndoorWorkout,
  isOwnBundleWorkout,
  decideRouteOutcome,
  utcOffsetSecondsAt,
  toUploadPayload,
  decideDefaultClaimChoice,
  PENDING_ROUTE_GRACE_MS,
} from '../convert';
import type { RouteLocationLike } from '../types';

function loc(overrides: Partial<RouteLocationLike> = {}): RouteLocationLike {
  return { date: new Date('2026-12-01T10:00:00.000Z'), latitude: 46.05, longitude: 14.5, ...overrides };
}

describe('mergeAndSortRouteLocations', () => {
  it('concatenates multiple routes and sorts by date ascending', () => {
    const a = loc({ date: new Date('2026-12-01T10:00:05.000Z'), latitude: 46.06 });
    const b = loc({ date: new Date('2026-12-01T10:00:00.000Z'), latitude: 46.05 });
    const c = loc({ date: new Date('2026-12-01T10:00:10.000Z'), latitude: 46.07 });

    const result = mergeAndSortRouteLocations([{ locations: [a] }, { locations: [b, c] }]);

    expect(result.map((r) => r.latitude)).toEqual([46.05, 46.06, 46.07]);
  });

  it('returns an empty array for no routes or empty routes', () => {
    expect(mergeAndSortRouteLocations([])).toEqual([]);
    expect(mergeAndSortRouteLocations([{ locations: [] }, { locations: [] }])).toEqual([]);
  });

  it('does not mutate the input arrays', () => {
    const original = [loc({ date: new Date('2026-12-01T10:00:10.000Z') }), loc({ date: new Date('2026-12-01T10:00:00.000Z') })];
    const copy = [...original];
    mergeAndSortRouteLocations([{ locations: original }]);
    expect(original).toEqual(copy);
  });
});

describe('isIndoorWorkout', () => {
  it('is true only when HKMetadataKeyIndoorWorkout is exactly true', () => {
    expect(isIndoorWorkout({ HKMetadataKeyIndoorWorkout: true })).toBe(true);
    expect(isIndoorWorkout({ HKMetadataKeyIndoorWorkout: false })).toBe(false);
    expect(isIndoorWorkout({})).toBe(false);
    expect(isIndoorWorkout(null)).toBe(false);
    expect(isIndoorWorkout(undefined)).toBe(false);
    expect(isIndoorWorkout({ HKMetadataKeyIndoorWorkout: 'true' })).toBe(false); // a truthy-but-wrong-type value doesn't count
  });
});

describe('isOwnBundleWorkout', () => {
  it('matches our own bundle id and only our own', () => {
    expect(isOwnBundleWorkout('com.filip90.runner', 'com.filip90.runner')).toBe(true);
    expect(isOwnBundleWorkout('com.apple.health.workout', 'com.filip90.runner')).toBe(false);
    expect(isOwnBundleWorkout(null, 'com.filip90.runner')).toBe(false);
    expect(isOwnBundleWorkout(undefined, 'com.filip90.runner')).toBe(false);
    expect(isOwnBundleWorkout('', 'com.filip90.runner')).toBe(false);
  });
});

describe('decideRouteOutcome', () => {
  const now = Date.parse('2026-12-01T12:00:00.000Z');

  it('processes immediately once a route exists, regardless of age', () => {
    expect(decideRouteOutcome({ hasRoute: true, workoutStartMs: now - 10 * 60 * 60 * 1000, nowMs: now })).toBe('process');
  });

  it('waits on a fresh workout with no route yet', () => {
    const startMs = now - 30 * 60 * 1000; // 30 minutes old
    expect(decideRouteOutcome({ hasRoute: false, workoutStartMs: startMs, nowMs: now })).toBe('wait');
  });

  it('gives up after the grace period with still no route', () => {
    const startMs = now - (PENDING_ROUTE_GRACE_MS + 60_000); // just over 2h old
    expect(decideRouteOutcome({ hasRoute: false, workoutStartMs: startMs, nowMs: now })).toBe('no_gps');
  });

  it('is exactly at the boundary: age == graceMs already counts as "2h have passed" (no_gps), not one tick short', () => {
    const startMs = now - PENDING_ROUTE_GRACE_MS;
    expect(decideRouteOutcome({ hasRoute: false, workoutStartMs: startMs, nowMs: now })).toBe('no_gps');
  });

  it('is one millisecond under the boundary: still waits', () => {
    const startMs = now - PENDING_ROUTE_GRACE_MS + 1;
    expect(decideRouteOutcome({ hasRoute: false, workoutStartMs: startMs, nowMs: now })).toBe('wait');
  });

  it('respects a custom graceMs', () => {
    const startMs = now - 10 * 60 * 1000; // 10 minutes old
    expect(decideRouteOutcome({ hasRoute: false, workoutStartMs: startMs, nowMs: now, graceMs: 5 * 60 * 1000 })).toBe('no_gps');
  });
});

describe('utcOffsetSecondsAt', () => {
  // Reassigning process.env.TZ mid-process does NOT reliably change what
  // Date.prototype.getTimezoneOffset() returns in this Node/Jest
  // environment (confirmed by actually running a TZ-switching version of
  // this test: the second switch was silently ignored, returning the
  // first zone's offset) -- V8 caches the local timezone rather than
  // re-reading TZ per call. So this only tests the one relationship that
  // matters -- the sign flip -- in whatever zone the test runner is
  // actually in, which holds regardless of what that zone is.
  it('is the negative of getTimezoneOffset, in seconds, in this runner\'s actual timezone', () => {
    const d = new Date('2026-06-01T12:00:00.000Z');
    expect(utcOffsetSecondsAt(d)).toBe(-d.getTimezoneOffset() * 60);
  });

  it('is a whole number of seconds and a multiple of 60 (every real UTC offset is whole minutes)', () => {
    const d = new Date('2026-06-01T12:00:00.000Z');
    expect(Number.isInteger(utcOffsetSecondsAt(d))).toBe(true);
    expect(utcOffsetSecondsAt(d) % 60).toBe(0);
  });
});

describe('toUploadPayload', () => {
  const startDate = new Date('2026-12-01T10:00:00.000Z');
  const endDate = new Date('2026-12-01T10:30:00.000Z');

  function baseParams() {
    return {
      workoutUuid: 'ABCD-1234',
      startDate,
      endDate,
      distanceM: 5000,
      avgHr: 140,
      maxHr: 165,
      elevationGainM: 42,
      deviceName: 'Apple Watch Series 9',
      sourceName: 'Workout',
      locations: [loc({ date: startDate, altitude: 300, horizontalAccuracy: 5 })],
      description: '  Nice morning run  ',
      claimTerritory: true,
      placeLabel: 'Tivoli Park',
    };
  }

  it('converts every field, including durationSec from the two dates', () => {
    const payload = toUploadPayload(baseParams());
    expect(payload.workoutUuid).toBe('ABCD-1234');
    expect(payload.startedAtUtc).toBe(startDate.toISOString());
    expect(payload.endedAtUtc).toBe(endDate.toISOString());
    expect(payload.durationSec).toBe(1800);
    expect(payload.distanceM).toBe(5000);
    expect(payload.avgHr).toBe(140);
    expect(payload.maxHr).toBe(165);
    expect(payload.elevationGainM).toBe(42);
    expect(payload.deviceName).toBe('Apple Watch Series 9');
    expect(payload.sourceName).toBe('Workout');
    expect(payload.claimTerritory).toBe(true);
    expect(payload.placeLabel).toBe('Tivoli Park');
  });

  it('trims the description and turns a blank one into null', () => {
    expect(toUploadPayload(baseParams()).description).toBe('Nice morning run');
    expect(toUploadPayload({ ...baseParams(), description: '   ' }).description).toBeNull();
    expect(toUploadPayload({ ...baseParams(), description: '' }).description).toBeNull();
  });

  it('maps each location to {lat, lon, t, alt, acc} with t in epoch ms', () => {
    const payload = toUploadPayload(baseParams());
    expect(payload.points).toEqual([{ lat: 46.05, lon: 14.5, t: startDate.getTime(), alt: 300, acc: 5 }]);
  });

  it('passes distanceM/elevationGainM through as null when the caller has none', () => {
    const payload = toUploadPayload({ ...baseParams(), distanceM: null, elevationGainM: null });
    expect(payload.distanceM).toBeNull();
    expect(payload.elevationGainM).toBeNull();
  });
});

describe('decideDefaultClaimChoice', () => {
  const now = '2026-12-01T12:00:00.000Z';

  it('defaults to Yes when the loop is closed, recent, and not already claimed today', () => {
    const result = decideDefaultClaimChoice({ gapMeters: 10, startedAtUtc: '2026-12-01T10:00:00.000Z', nowUtc: now, alreadyClaimedToday: false });
    expect(result).toEqual({ defaultChoice: true });
  });

  it('is exactly at the loop-close threshold (gap == threshold): still counts as closed', () => {
    const result = decideDefaultClaimChoice({ gapMeters: 40, startedAtUtc: '2026-12-01T10:00:00.000Z', nowUtc: now, alreadyClaimedToday: false });
    expect(result.defaultChoice).toBe(true);
  });

  it('defaults to No with a gap reason when the loop is not closed', () => {
    const result = decideDefaultClaimChoice({ gapMeters: 120, startedAtUtc: '2026-12-01T10:00:00.000Z', nowUtc: now, alreadyClaimedToday: false });
    expect(result.defaultChoice).toBe(false);
    expect(result.disabledReason).toBe('Loop not closed, gap 120 m');
  });

  it('defaults to No when the gap could not be computed at all', () => {
    const result = decideDefaultClaimChoice({ gapMeters: null, startedAtUtc: '2026-12-01T10:00:00.000Z', nowUtc: now, alreadyClaimedToday: false });
    expect(result.defaultChoice).toBe(false);
    expect(result.disabledReason).toBe('Loop not closed, gap unknown');
  });

  it('defaults to No when older than the max age, even with a closed loop', () => {
    const result = decideDefaultClaimChoice({ gapMeters: 5, startedAtUtc: '2026-11-01T10:00:00.000Z', nowUtc: now, alreadyClaimedToday: false });
    expect(result.defaultChoice).toBe(false);
    expect(result.disabledReason).toBe('Older than 7 days');
  });

  it('defaults to No when territory was already claimed today, even with a closed loop', () => {
    const result = decideDefaultClaimChoice({ gapMeters: 5, startedAtUtc: '2026-12-01T10:00:00.000Z', nowUtc: now, alreadyClaimedToday: true });
    expect(result.defaultChoice).toBe(false);
    expect(result.disabledReason).toBe('Already claimed territory today');
  });

  it('checks already-claimed before the age/gap reasons (most specific/actionable reason wins)', () => {
    // old AND already claimed -- already-claimed is checked first
    const result = decideDefaultClaimChoice({ gapMeters: null, startedAtUtc: '2026-01-01T10:00:00.000Z', nowUtc: now, alreadyClaimedToday: true });
    expect(result.disabledReason).toBe('Already claimed territory today');
  });
});
