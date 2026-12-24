import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Platform, type AlertButton } from 'react-native';

import { clearAccessRequestedFlag, isAvailable, requestReadAccess } from '@/services/healthImport/healthKitClient';
import { enqueueRun, removeFromQueue, setAnchor, getAnchor } from '@/services/healthImport/queue';
import {
  getLastCheckedAt,
  isHealthImportEnabled,
  setHealthImportEnabled,
  setLastCheckedAt,
} from '@/services/healthImport/settings';
import { syncNow } from '@/services/healthImport/sync';
import type { PendingWatchRun } from '@/services/healthImport/types';

import { useWatchRuns, type WatchRuns } from '../use-watch-runs';
import { showInfo } from '@/services/toast';

jest.mock('@/services/toast', () => ({ showError: jest.fn(), showInfo: jest.fn(), showSuccess: jest.fn(), getToast: () => null, subscribeToToasts: () => () => {} }));
// Comes with jest-expo, which doesn't bring its types along.
const { act, create } = jest.requireActual('react-test-renderer');

// The queue and the settings are the real ones, on AsyncStorage's own mock.
jest.mock('@/services/authService', () => ({ getCurrentUser: jest.fn(async () => ({ id: 'me' })) }));
jest.mock('@/services/healthImport/healthKitClient', () => ({
  clearAccessRequestedFlag: jest.fn(),
  isAvailable: jest.fn(),
  requestReadAccess: jest.fn(),
}));
jest.mock('@/services/healthImport/sync', () => ({ syncNow: jest.fn() }));
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));

const ME = 'me';
const EARLIER = '2026-12-01T08:00:00.000Z';
const sync = jest.mocked(syncNow);

const watchRun = (workoutUuid: string, queuedAtUtc: string) => ({ workoutUuid, queuedAtUtc }) as PendingWatchRun;
const addRuns = async () => {
  await enqueueRun(ME, watchRun('newer', '2026-12-22T10:00:00Z'));
  await enqueueRun(ME, watchRun('older', '2026-12-21T10:00:00Z'));
};

let hook: WatchRuns;
function Probe() {
  const result = useWatchRuns();
  jest.requireActual('react').useEffect(() => {
    hook = result;
  });
  return null;
}
const openScreen = () => act(async () => void create(<Probe />));
const queued = () => hook.queue.map((run) => run.workoutUuid);

const lastAlert = () => jest.mocked(Alert.alert).mock.calls.at(-1)!;
/** Presses a button of the alert that's on screen. */
const choose = (text: string) =>
  act(async () => {
    const button = (lastAlert()[2] as AlertButton[]).find((option) => option.text === text);
    if (!button) throw new Error(`No "${text}" in the alert`);
    button.onPress?.();
  });
const openOptions = () => act(async () => hook.openOptions());

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  jest.replaceProperty(Platform, 'OS', 'ios');
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.mocked(isAvailable).mockReturnValue(true);
  sync.mockResolvedValue({ ran: true, newlyQueued: 0 });
});

it('stays off and empty on Android', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await setHealthImportEnabled(ME, true);
  await addRuns();
  await openScreen();
  expect(hook).toMatchObject({ enabled: false, queue: [], lastChecked: null });
  expect(sync).not.toHaveBeenCalled();
});

describe('opening the screen', () => {
  it('loads the queue, oldest first, and checks for new runs when turned on', async () => {
    await setHealthImportEnabled(ME, true);
    await setLastCheckedAt(ME, EARLIER);
    await addRuns();
    await openScreen();
    expect(hook.enabled).toBe(true);
    expect(queued()).toEqual(['older', 'newer']);
    expect(sync).toHaveBeenCalledWith(ME);
    expect(hook.lastChecked).not.toBe(EARLIER);
    expect(await getLastCheckedAt(ME)).toBe(hook.lastChecked);
  });

  it("keeps the old time when the check didn't run", async () => {
    sync.mockResolvedValue({ ran: false, newlyQueued: 0 });
    await setHealthImportEnabled(ME, true);
    await setLastCheckedAt(ME, EARLIER);
    await openScreen();
    expect(hook.lastChecked).toBe(EARLIER);
  });

  it("doesn't check while turned off", async () => {
    await openScreen();
    expect(hook.enabled).toBe(false);
    expect(sync).not.toHaveBeenCalled();
  });
});

describe('turning on', () => {
  it('asks for access before the first check', async () => {
    sync.mockImplementation(async () => {
      await addRuns();
      return { ran: true, newlyQueued: 2 };
    });
    await openScreen();
    await openOptions();
    expect(requestReadAccess).not.toHaveBeenCalled();
    await choose('Continue');

    const askedAt = jest.mocked(requestReadAccess).mock.invocationCallOrder[0];
    expect(askedAt).toBeLessThan(sync.mock.invocationCallOrder[0]);
    expect(await isHealthImportEnabled(ME)).toBe(true);
    expect(hook).toMatchObject({ enabled: true, busy: false });
    expect(queued()).toEqual(['older', 'newer']);
    expect(lastAlert()[0]).toBe('Apple Watch runs');
  });

  it('gives a hint when nothing was found', async () => {
    await openScreen();
    await openOptions();
    await choose('Continue');
    expect(showInfo).toHaveBeenCalledWith('No runs found?', expect.any(String));
  });

  it('stays off without Apple Health', async () => {
    jest.mocked(isAvailable).mockReturnValue(false);
    await openScreen();
    await openOptions();
    await choose('Continue');
    expect(showInfo).toHaveBeenCalledWith('Not available', expect.any(String));
    expect(requestReadAccess).not.toHaveBeenCalled();
    expect(hook.enabled).toBe(false);
  });
});

describe('when turned on', () => {
  beforeEach(async () => {
    await setHealthImportEnabled(ME, true);
    await addRuns();
    await openScreen();
  });

  it('checks again from the options', async () => {
    await openOptions();
    await choose('Check for new runs');
    expect(sync).toHaveBeenCalledTimes(2);
    expect(hook.busy).toBe(false);
  });

  it('clears everything when turned off', async () => {
    await setAnchor(ME, 'anchor');
    await openOptions();
    await choose('Turn off');
    expect(hook).toMatchObject({ enabled: false, lastChecked: null, queue: [] });
    expect(await isHealthImportEnabled(ME)).toBe(false);
    expect(await getLastCheckedAt(ME)).toBeNull();
    expect(await getAnchor(ME)).toBeNull();
    expect(clearAccessRequestedFlag).toHaveBeenCalled();
  });

  it('counts the review up and ends it after the last run', async () => {
    await act(async () => hook.startReview());
    expect(hook.isReviewing).toBe(true);
    expect(hook.review).toEqual({ total: 2, handled: 0 });

    await removeFromQueue(ME, 'older');
    await act(async () => hook.reviewNext());
    expect(hook.review).toEqual({ total: 2, handled: 1 });
    expect(queued()).toEqual(['newer']);

    await removeFromQueue(ME, 'newer');
    await act(async () => hook.reviewNext());
    expect(hook.isReviewing).toBe(false);
    // The popup is still sliding away with these numbers on it.
    expect(hook.review).toEqual({ total: 2, handled: 2 });
    expect(queued()).toEqual([]);
  });

  it('keeps the runs when the review is closed halfway', async () => {
    await act(async () => hook.startReview());
    await act(async () => hook.closeReview());
    expect(hook.isReviewing).toBe(false);
    expect(queued()).toEqual(['older', 'newer']);
  });
});

it("doesn't start a review without runs", async () => {
  await openScreen();
  await act(async () => hook.startReview());
  expect(hook.isReviewing).toBe(false);
});
