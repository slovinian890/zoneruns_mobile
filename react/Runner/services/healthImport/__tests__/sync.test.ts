import AsyncStorage from '@react-native-async-storage/async-storage';
import * as queue from '../queue';
import * as hk from '../healthKitClient';
import { PENDING_ROUTE_GRACE_MS } from '../convert';

// An explicit factory, not a bare `jest.mock('../healthKitClient')` --
// Jest's auto-mock still has to load the REAL module once to introspect
// its exports, and that drags in @kingstinct/react-native-healthkit ->
// react-native-nitro-modules's native-module loader, which uses raw ESM
// `import` syntax Jest's transformer doesn't cover (confirmed by actually
// hitting "Cannot use import statement outside a module" with the bare
// form). A factory replaces the module outright, so the real file -- and
// its native dependency chain -- is never loaded at all.
jest.mock('../healthKitClient', () => ({
  isAvailable: jest.fn(),
  hasRequestedAccess: jest.fn(),
  requestReadAccess: jest.fn(),
  clearAccessRequestedFlag: jest.fn(),
  fetchWorkoutsSinceAnchor: jest.fn(),
  fetchWorkoutByUuid: jest.fn(),
  getWorkoutRoutes: jest.fn(),
  getHeartRateStats: jest.fn(),
  getTotalDistanceMeters: jest.fn(),
  getDeviceName: jest.fn(),
  getSourceName: jest.fn(),
  getSourceBundleId: jest.fn(),
  isOwnBundleId: jest.fn(),
  enableBackgroundSync: jest.fn(),
  subscribeToWorkoutChanges: jest.fn(),
  UpdateFrequency: { immediate: 1, hourly: 2, daily: 3, weekly: 4 },
}));

// Imported after the mock so sync.ts picks up the mocked healthKitClient.
import { syncNow } from '../sync';

const mockedHk = hk as jest.Mocked<typeof hk>;
const USER = 'user-1';

function fakeWorkout(overrides: Partial<{ uuid: string; startDate: Date; endDate: Date; metadata: Record<string, unknown> }> = {}) {
  return {
    uuid: 'workout-1',
    startDate: new Date('2026-12-01T10:00:00.000Z'),
    endDate: new Date('2026-12-01T10:30:00.000Z'),
    metadata: {},
    ...overrides,
  } as unknown as hk.WorkoutProxy;
}

function fakeRoute(locations: { latitude: number; longitude: number; date: Date }[]): hk.WorkoutRoute {
  return { locations } as unknown as hk.WorkoutRoute;
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  // Sensible defaults every test can override piecemeal.
  mockedHk.isAvailable.mockReturnValue(true);
  mockedHk.hasRequestedAccess.mockResolvedValue(true);
  mockedHk.isOwnBundleId.mockReturnValue(false);
  mockedHk.getSourceBundleId.mockReturnValue(null);
  mockedHk.getWorkoutRoutes.mockResolvedValue([]);
  mockedHk.getHeartRateStats.mockResolvedValue({ avgHr: null, maxHr: null });
  mockedHk.getTotalDistanceMeters.mockReturnValue(null);
  mockedHk.getDeviceName.mockReturnValue(null);
  mockedHk.getSourceName.mockReturnValue(null);
  mockedHk.fetchWorkoutByUuid.mockResolvedValue(null);
  mockedHk.fetchWorkoutsSinceAnchor.mockResolvedValue({ workouts: [], newAnchor: 'anchor-0' });
});

describe('syncNow: gating', () => {
  it('does not run when HealthKit is unavailable (Android/web)', async () => {
    mockedHk.isAvailable.mockReturnValue(false);
    const result = await syncNow(USER);
    expect(result).toEqual({ ran: false, newlyQueued: 0 });
    expect(mockedHk.fetchWorkoutsSinceAnchor).not.toHaveBeenCalled();
  });

  it('does not run when read access was never requested', async () => {
    mockedHk.hasRequestedAccess.mockResolvedValue(false);
    const result = await syncNow(USER);
    expect(result).toEqual({ ran: false, newlyQueued: 0 });
    expect(mockedHk.fetchWorkoutsSinceAnchor).not.toHaveBeenCalled();
  });

  it('two overlapping calls: the second no-ops while the first is in flight', async () => {
    let resolveFirst!: (v: { workouts: hk.WorkoutProxy[]; newAnchor: string }) => void;
    mockedHk.fetchWorkoutsSinceAnchor.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFirst = resolve;
      }),
    );

    const firstCall = syncNow(USER);
    // The first call is now suspended inside fetchWorkoutsSinceAnchor's
    // unresolved promise -- syncInFlight is true. Fire the second now.
    const secondResult = await syncNow(USER);
    expect(secondResult).toEqual({ ran: false, newlyQueued: 0 });

    resolveFirst({ workouts: [], newAnchor: 'anchor-1' });
    const firstResult = await firstCall;
    expect(firstResult.ran).toBe(true);

    // A sync after the first one finishes is allowed to run again.
    const thirdResult = await syncNow(USER);
    expect(thirdResult.ran).toBe(true);
  });
});

describe('syncNow: first sync vs later syncs', () => {
  it('passes a ~7-day sinceDate on the very first sync (no anchor yet)', async () => {
    await syncNow(USER);
    const callArgs = mockedHk.fetchWorkoutsSinceAnchor.mock.calls[0];
    expect(callArgs[0]).toBeNull();
    const sinceDate = callArgs[1] as Date;
    const ageDays = (Date.now() - sinceDate.getTime()) / (24 * 60 * 60 * 1000);
    expect(ageDays).toBeGreaterThan(6.9);
    expect(ageDays).toBeLessThan(7.1);
  });

  it('passes no sinceDate once an anchor already exists', async () => {
    await queue.setAnchor(USER, 'existing-anchor');
    await syncNow(USER);
    const callArgs = mockedHk.fetchWorkoutsSinceAnchor.mock.calls[0];
    expect(callArgs[0]).toBe('existing-anchor');
    expect(callArgs[1]).toBeUndefined();
  });

  it('persists the new anchor after a sync', async () => {
    mockedHk.fetchWorkoutsSinceAnchor.mockResolvedValue({ workouts: [], newAnchor: 'anchor-after' });
    await syncNow(USER);
    expect(await queue.getAnchor(USER)).toBe('anchor-after');
  });
});

describe('syncNow: queuing a normal workout', () => {
  it('queues a workout that has a route', async () => {
    const workout = fakeWorkout();
    mockedHk.fetchWorkoutsSinceAnchor.mockResolvedValue({ workouts: [workout], newAnchor: 'anchor-1' });
    mockedHk.getWorkoutRoutes.mockResolvedValue([
      fakeRoute([{ latitude: 46.05, longitude: 14.5, date: new Date('2026-12-01T10:00:00.000Z') }]),
    ]);
    mockedHk.getHeartRateStats.mockResolvedValue({ avgHr: 140, maxHr: 160 });
    mockedHk.getTotalDistanceMeters.mockReturnValue(5000);
    mockedHk.getDeviceName.mockReturnValue('Apple Watch Series 9');

    const result = await syncNow(USER);
    expect(result).toEqual({ ran: true, newlyQueued: 1 });

    const q = await queue.getQueue(USER);
    expect(q).toHaveLength(1);
    expect(q[0].workoutUuid).toBe('workout-1');
    expect(q[0].avgHr).toBe(140);
    expect(q[0].maxHr).toBe(160);
    expect(q[0].distanceM).toBe(5000);
    expect(q[0].deviceName).toBe('Apple Watch Series 9');
    expect(q[0].points).toEqual([{ lat: 46.05, lon: 14.5, t: Date.parse('2026-12-01T10:00:00.000Z'), alt: undefined, acc: undefined }]);
  });

  it('skips an indoor workout entirely (not queued, not pending-route)', async () => {
    const workout = fakeWorkout({ metadata: { HKMetadataKeyIndoorWorkout: true } });
    mockedHk.fetchWorkoutsSinceAnchor.mockResolvedValue({ workouts: [workout], newAnchor: 'anchor-1' });
    mockedHk.getWorkoutRoutes.mockResolvedValue([fakeRoute([{ latitude: 46.05, longitude: 14.5, date: new Date() }])]);

    const result = await syncNow(USER);
    expect(result.newlyQueued).toBe(0);
    expect(await queue.getQueue(USER)).toEqual([]);
    expect(await queue.getPendingRouteWorkouts(USER)).toEqual([]);
  });

  it('skips a workout written by our own app (never re-import our own data)', async () => {
    mockedHk.isOwnBundleId.mockReturnValue(true);
    const workout = fakeWorkout();
    mockedHk.fetchWorkoutsSinceAnchor.mockResolvedValue({ workouts: [workout], newAnchor: 'anchor-1' });

    const result = await syncNow(USER);
    expect(result.newlyQueued).toBe(0);
    expect(await queue.getQueue(USER)).toEqual([]);
  });

  it('skips a workout whose uuid is already in the handled set (defensive)', async () => {
    await queue.markHandled(USER, 'workout-1');
    const workout = fakeWorkout();
    mockedHk.fetchWorkoutsSinceAnchor.mockResolvedValue({ workouts: [workout], newAnchor: 'anchor-1' });
    mockedHk.getWorkoutRoutes.mockResolvedValue([fakeRoute([{ latitude: 46.05, longitude: 14.5, date: new Date() }])]);

    const result = await syncNow(USER);
    expect(result.newlyQueued).toBe(0);
    expect(await queue.getQueue(USER)).toEqual([]);
  });
});

describe('syncNow: the route-not-landed-yet retry', () => {
  it('a fresh workout with no route is parked in pendingRoute, not queued, not handled', async () => {
    const recentStart = new Date(Date.now() - 20 * 60 * 1000); // 20 minutes old
    const workout = fakeWorkout({ startDate: recentStart });
    mockedHk.fetchWorkoutsSinceAnchor.mockResolvedValue({ workouts: [workout], newAnchor: 'anchor-1' });
    mockedHk.getWorkoutRoutes.mockResolvedValue([]); // no route yet

    const result = await syncNow(USER);
    expect(result.newlyQueued).toBe(0);
    expect(await queue.getQueue(USER)).toEqual([]);

    const pending = await queue.getPendingRouteWorkouts(USER);
    expect(pending).toHaveLength(1);
    expect(pending[0].workoutUuid).toBe('workout-1');

    expect((await queue.getHandledSet(USER)).has('workout-1')).toBe(false);
  });

  it('a workout older than the grace period with no route is marked handled and dropped, not queued', async () => {
    const oldStart = new Date(Date.now() - (PENDING_ROUTE_GRACE_MS + 60_000));
    const workout = fakeWorkout({ startDate: oldStart });
    mockedHk.fetchWorkoutsSinceAnchor.mockResolvedValue({ workouts: [workout], newAnchor: 'anchor-1' });
    mockedHk.getWorkoutRoutes.mockResolvedValue([]);

    const result = await syncNow(USER);
    expect(result.newlyQueued).toBe(0);
    expect(await queue.getQueue(USER)).toEqual([]);
    expect(await queue.getPendingRouteWorkouts(USER)).toEqual([]);
    expect((await queue.getHandledSet(USER)).has('workout-1')).toBe(true);
  });

  it('a previously-pending workout whose route has now landed gets queued via a direct per-uuid refetch, and leaves the pending list', async () => {
    const start = new Date('2026-12-01T10:00:00.000Z');
    await queue.setPendingRouteWorkouts(USER, [
      { workoutUuid: 'workout-1', startedAtUtc: start.toISOString(), firstSeenAtUtc: start.toISOString() },
    ]);

    mockedHk.fetchWorkoutsSinceAnchor.mockResolvedValue({ workouts: [], newAnchor: 'anchor-1' }); // nothing new from the anchor query itself
    mockedHk.fetchWorkoutByUuid.mockResolvedValue(fakeWorkout({ startDate: start }));
    mockedHk.getWorkoutRoutes.mockResolvedValue([fakeRoute([{ latitude: 46.05, longitude: 14.5, date: start }])]);

    const result = await syncNow(USER);
    expect(result.newlyQueued).toBe(1);
    expect(mockedHk.fetchWorkoutByUuid).toHaveBeenCalledWith('workout-1');

    const q = await queue.getQueue(USER);
    expect(q.map((r) => r.workoutUuid)).toEqual(['workout-1']);
    expect(await queue.getPendingRouteWorkouts(USER)).toEqual([]);
  });

  it('a previously-pending workout still with no route, and now past the grace period, is marked handled', async () => {
    const oldStart = new Date(Date.now() - (PENDING_ROUTE_GRACE_MS + 60_000));
    await queue.setPendingRouteWorkouts(USER, [
      { workoutUuid: 'workout-1', startedAtUtc: oldStart.toISOString(), firstSeenAtUtc: oldStart.toISOString() },
    ]);
    mockedHk.fetchWorkoutByUuid.mockResolvedValue(fakeWorkout({ startDate: oldStart }));
    mockedHk.getWorkoutRoutes.mockResolvedValue([]);

    await syncNow(USER);

    expect(await queue.getPendingRouteWorkouts(USER)).toEqual([]);
    expect((await queue.getHandledSet(USER)).has('workout-1')).toBe(true);
  });

  it('a previously-pending workout that cannot be refetched at all stays pending rather than being silently dropped', async () => {
    const start = new Date('2026-12-01T10:00:00.000Z');
    await queue.setPendingRouteWorkouts(USER, [
      { workoutUuid: 'workout-1', startedAtUtc: start.toISOString(), firstSeenAtUtc: start.toISOString() },
    ]);
    mockedHk.fetchWorkoutByUuid.mockResolvedValue(null); // transient failure / not found

    await syncNow(USER);

    expect(await queue.getPendingRouteWorkouts(USER)).toHaveLength(1);
    expect((await queue.getHandledSet(USER)).has('workout-1')).toBe(false);
  });
});
