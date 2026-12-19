import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getQueue,
  enqueueRun,
  updateQueuedRun,
  removeFromQueue,
  oldestFirst,
  getHandledSet,
  markHandled,
  getAnchor,
  setAnchor,
  getPendingRouteWorkouts,
  setPendingRouteWorkouts,
  clearAllForUser,
} from '../queue';
import type { PendingWatchRun } from '../types';

const USER = 'user-1';

function makeRun(overrides: Partial<PendingWatchRun> = {}): PendingWatchRun {
  return {
    workoutUuid: 'uuid-1',
    startedAtUtc: '2026-12-01T10:00:00.000Z',
    endedAtUtc: '2026-12-01T10:30:00.000Z',
    utcOffsetSeconds: 3600,
    durationSec: 1800,
    distanceM: 5000,
    avgHr: 140,
    maxHr: 160,
    elevationGainM: 20,
    deviceName: 'Apple Watch Series 9',
    sourceName: 'Workout',
    points: [],
    queuedAtUtc: '2026-12-01T10:35:00.000Z',
    description: '',
    claimTerritory: true,
    ...overrides,
  };
}

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('oldestFirst', () => {
  it('sorts by queuedAtUtc ascending, independent of input order', () => {
    const a = makeRun({ workoutUuid: 'a', queuedAtUtc: '2026-12-03T00:00:00.000Z' });
    const b = makeRun({ workoutUuid: 'b', queuedAtUtc: '2026-12-01T00:00:00.000Z' });
    const c = makeRun({ workoutUuid: 'c', queuedAtUtc: '2026-12-02T00:00:00.000Z' });
    expect(oldestFirst([a, b, c]).map((r) => r.workoutUuid)).toEqual(['b', 'c', 'a']);
  });

  it('does not mutate the input array', () => {
    const a = makeRun({ workoutUuid: 'a', queuedAtUtc: '2026-12-03T00:00:00.000Z' });
    const b = makeRun({ workoutUuid: 'b', queuedAtUtc: '2026-12-01T00:00:00.000Z' });
    const input = [a, b];
    oldestFirst(input);
    expect(input).toEqual([a, b]);
  });
});

describe('enqueueRun / getQueue', () => {
  it('starts empty for a user with nothing queued', async () => {
    expect(await getQueue(USER)).toEqual([]);
  });

  it('adds a run and it comes back out', async () => {
    await enqueueRun(USER, makeRun());
    const queue = await getQueue(USER);
    expect(queue).toHaveLength(1);
    expect(queue[0].workoutUuid).toBe('uuid-1');
  });

  it('never queues the same workoutUuid twice', async () => {
    await enqueueRun(USER, makeRun({ description: 'first' }));
    await enqueueRun(USER, makeRun({ description: 'second' })); // same uuid-1
    const queue = await getQueue(USER);
    expect(queue).toHaveLength(1);
    expect(queue[0].description).toBe('first'); // the second enqueue was a true no-op, not an overwrite
  });

  it('queues three different runs independently, oldest first when read back through oldestFirst', async () => {
    await enqueueRun(USER, makeRun({ workoutUuid: 'a', queuedAtUtc: '2026-12-03T00:00:00.000Z' }));
    await enqueueRun(USER, makeRun({ workoutUuid: 'b', queuedAtUtc: '2026-12-01T00:00:00.000Z' }));
    await enqueueRun(USER, makeRun({ workoutUuid: 'c', queuedAtUtc: '2026-12-02T00:00:00.000Z' }));
    const queue = oldestFirst(await getQueue(USER));
    expect(queue.map((r) => r.workoutUuid)).toEqual(['b', 'c', 'a']);
  });

  it('keeps users separate', async () => {
    await enqueueRun('user-a', makeRun({ workoutUuid: 'a' }));
    await enqueueRun('user-b', makeRun({ workoutUuid: 'b' }));
    expect((await getQueue('user-a')).map((r) => r.workoutUuid)).toEqual(['a']);
    expect((await getQueue('user-b')).map((r) => r.workoutUuid)).toEqual(['b']);
  });
});

describe('updateQueuedRun', () => {
  it('merges a patch into the matching run only', async () => {
    await enqueueRun(USER, makeRun({ workoutUuid: 'a', description: '' }));
    await enqueueRun(USER, makeRun({ workoutUuid: 'b', description: '' }));

    await updateQueuedRun(USER, 'a', { description: 'Great run', claimTerritory: false });

    const queue = await getQueue(USER);
    const a = queue.find((r) => r.workoutUuid === 'a')!;
    const b = queue.find((r) => r.workoutUuid === 'b')!;
    expect(a.description).toBe('Great run');
    expect(a.claimTerritory).toBe(false);
    expect(b.description).toBe(''); // untouched
  });

  it('is a no-op if the workoutUuid is not queued', async () => {
    await enqueueRun(USER, makeRun({ workoutUuid: 'a' }));
    await updateQueuedRun(USER, 'does-not-exist', { description: 'x' });
    const queue = await getQueue(USER);
    expect(queue).toHaveLength(1);
    expect(queue[0].description).toBe('');
  });
});

describe('removeFromQueue', () => {
  it('removes only the matching run', async () => {
    await enqueueRun(USER, makeRun({ workoutUuid: 'a' }));
    await enqueueRun(USER, makeRun({ workoutUuid: 'b' }));
    await removeFromQueue(USER, 'a');
    const queue = await getQueue(USER);
    expect(queue.map((r) => r.workoutUuid)).toEqual(['b']);
  });
});

describe('handled set', () => {
  it('starts empty', async () => {
    expect((await getHandledSet(USER)).size).toBe(0);
  });

  it('marks a uuid handled and it persists', async () => {
    await markHandled(USER, 'uuid-1');
    const set = await getHandledSet(USER);
    expect(set.has('uuid-1')).toBe(true);
    expect(set.has('uuid-2')).toBe(false);
  });

  it('accumulates multiple handled uuids without losing earlier ones', async () => {
    await markHandled(USER, 'uuid-1');
    await markHandled(USER, 'uuid-2');
    const set = await getHandledSet(USER);
    expect([...set].sort()).toEqual(['uuid-1', 'uuid-2']);
  });

  it('marking the same uuid twice does not duplicate it', async () => {
    await markHandled(USER, 'uuid-1');
    await markHandled(USER, 'uuid-1');
    const set = await getHandledSet(USER);
    expect([...set]).toEqual(['uuid-1']);
  });
});

describe('anchor', () => {
  it('is null before anything is stored', async () => {
    expect(await getAnchor(USER)).toBeNull();
  });

  it('round-trips a stored anchor', async () => {
    await setAnchor(USER, 'anchor-abc');
    expect(await getAnchor(USER)).toBe('anchor-abc');
  });

  it('setAnchor with an empty string is a no-op (never regress to "from the beginning")', async () => {
    await setAnchor(USER, 'anchor-abc');
    await setAnchor(USER, '');
    expect(await getAnchor(USER)).toBe('anchor-abc');
  });
});

describe('pending-route workouts', () => {
  it('round-trips the list', async () => {
    await setPendingRouteWorkouts(USER, [
      { workoutUuid: 'a', startedAtUtc: '2026-12-01T10:00:00.000Z', firstSeenAtUtc: '2026-12-01T10:05:00.000Z' },
    ]);
    const list = await getPendingRouteWorkouts(USER);
    expect(list).toHaveLength(1);
    expect(list[0].workoutUuid).toBe('a');
  });

  it('starts empty', async () => {
    expect(await getPendingRouteWorkouts(USER)).toEqual([]);
  });
});

describe('clearAllForUser', () => {
  it('empties the queue, handled set, anchor, and pending-route list for that user only', async () => {
    await enqueueRun(USER, makeRun());
    await markHandled(USER, 'some-other-uuid');
    await setAnchor(USER, 'anchor-abc');
    await setPendingRouteWorkouts(USER, [{ workoutUuid: 'x', startedAtUtc: 'a', firstSeenAtUtc: 'b' }]);
    await enqueueRun('other-user', makeRun({ workoutUuid: 'untouched' }));

    await clearAllForUser(USER);

    expect(await getQueue(USER)).toEqual([]);
    expect((await getHandledSet(USER)).size).toBe(0);
    expect(await getAnchor(USER)).toBeNull();
    expect(await getPendingRouteWorkouts(USER)).toEqual([]);
    expect(await getQueue('other-user')).toHaveLength(1); // other users are untouched
  });
});
