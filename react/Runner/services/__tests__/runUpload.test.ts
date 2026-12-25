/** Finishes runs against a made-up server that can be offline, lose its answer, or refuse. supabase-js is the real one. */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getPendingRuns } from '../pendingRuns';
import { saveRun, UPLOAD_PATIENCE_MS, uploadPendingRuns } from '../runUpload';
import { checkAndAwardAchievements, updateUserStatsAfterRun } from '../statsService';
import { getToast, hideToast } from '../toast';

type Mode = 'online' | 'offline' | 'answerLost' | 'noData' | 'signInExpired' | 'refuses';
let mockMode: Mode = 'online';
const mockServer = new Map<string, { id: string }>();
const mockInserts = jest.fn();

const mockFetch = async (url: string, init: { method?: string; body?: string }) => {
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (mockMode === 'offline') throw new TypeError('Network request failed');
  if (mockMode === 'noData') return new Promise<Response>(() => {});
  if (mockMode === 'signInExpired') return reply(401, { code: 'PGRST301', message: 'JWT expired' });
  if (init.method !== 'POST') return reply(200, mockServer.get(/id=eq\.([\w-]+)/.exec(String(url))![1]));
  if (mockMode === 'refuses') return reply(400, { code: '23514', message: 'violates check constraint' });
  const run = JSON.parse(init.body!);
  if (mockServer.has(run.id)) return reply(409, { code: '23505', message: 'duplicate key value' });
  mockInserts(run.id);
  mockServer.set(run.id, run);
  if (mockMode === 'answerLost') throw new TypeError('Network request failed');
  return reply(201, run);
};

jest.mock('../supabase', () => ({
  supabase: jest.requireActual('@supabase/supabase-js').createClient('https://x.supabase.co', 'key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (url: string, init: object) => mockFetch(url, init) },
  }),
  watchSignedInUser: jest.fn(),
}));
let mockUserId = 'ana';
jest.mock('../authService', () => ({ getCurrentUser: async () => ({ id: mockUserId }) }));
jest.mock('../statsService', () => ({ updateUserStatsAfterRun: jest.fn(), checkAndAwardAchievements: jest.fn() }));
jest.mock('../competitiveRunService', () => ({ isWithinCompetitiveWindow: () => true }));
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { addEventListener: jest.fn() } }));
let mockNextId = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `00000000-0000-4000-8000-${String(++mockNextId).padStart(12, '0')}` }));

const input = (km = 5) => ({ run_date: '2026-12-24', run_time: `10:0${km}:00`, distance_km: km });

beforeEach(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(updateUserStatsAfterRun).mockReset().mockResolvedValue({ success: true, stats: { total_runs: 1 } as never });
  jest.mocked(checkAndAwardAchievements).mockReset().mockResolvedValue([]);
  mockMode = 'online';
  mockUserId = 'ana';
  mockServer.clear();
  mockInserts.mockClear();
  hideToast(getToast()?.id ?? 0);
  await AsyncStorage.clear();
});

afterEach(() => jest.useRealTimers());

test('online: the run is on the server and no longer waits', async () => {
  expect(await saveRun(input())).toMatchObject({ run: { distance_km: 5 }, newBadges: [] });
  expect(mockServer.size).toBe(1);
  expect(await getPendingRuns('ana')).toEqual([]);
});

test('offline: the run stays on the phone, uploads later, and counts for stats and badges', async () => {
  mockMode = 'offline';
  expect(await saveRun(input())).toBe('waiting');
  expect(await getPendingRuns('ana')).toHaveLength(1);

  // Many failed tries never throw it away.
  for (let i = 0; i < 6; i++) await uploadPendingRuns();
  expect(await getPendingRuns('ana')).toHaveLength(1);

  mockMode = 'online';
  jest.mocked(checkAndAwardAchievements).mockResolvedValue([{ title: 'First 5 km' } as never]);
  await uploadPendingRuns();
  expect(mockServer.size).toBe(1);
  expect(await getPendingRuns('ana')).toEqual([]);
  expect(updateUserStatsAfterRun).toHaveBeenCalledTimes(1);
  expect(getToast()).toMatchObject({ title: 'Your run is uploaded', message: expect.stringContaining('First 5 km') });
});

test('several runs waiting: all of them upload', async () => {
  mockMode = 'offline';
  for (const km of [1, 2, 3]) await saveRun(input(km));
  expect((await getPendingRuns('ana')).map((run) => run.distance_km)).toEqual([3, 2, 1]);
  mockMode = 'online';
  await uploadPendingRuns();
  expect(mockServer.size).toBe(3);
  expect(getToast()?.title).toBe('3 runs are uploaded');
});

test('the server got it but its answer was lost: not saved twice', async () => {
  mockMode = 'answerLost';
  expect(await saveRun(input())).toBe('waiting');
  mockMode = 'online';
  await uploadPendingRuns();
  expect(mockInserts).toHaveBeenCalledTimes(1);
  expect(mockServer.size).toBe(1);
  expect(await getPendingRuns('ana')).toEqual([]);
});

test('signal without data: the runner waits 10 seconds at most', async () => {
  jest.useFakeTimers();
  mockMode = 'noData';
  const saving = saveRun(input());
  await jest.advanceTimersByTimeAsync(UPLOAD_PATIENCE_MS);
  expect(await saving).toBe('waiting');
  expect(await getPendingRuns('ana')).toHaveLength(1);
});

test('an expired sign-in or a refusal keeps the run, and a refused one does not hold up the others', async () => {
  mockMode = 'signInExpired';
  expect(await saveRun(input(1))).toBe('waiting');
  mockMode = 'refuses';
  expect(await saveRun(input(2))).toBe('waiting');
  mockMode = 'online';
  await uploadPendingRuns();
  expect(mockServer.size).toBe(1);
  expect((await getPendingRuns('ana')).map((run) => run.distance_km)).toEqual([2]);
});

test("another account doesn't get the run", async () => {
  mockMode = 'offline';
  await saveRun(input());
  mockMode = 'online';
  mockUserId = 'bor';
  await uploadPendingRuns();
  expect(mockServer.size).toBe(0);
  mockUserId = 'ana';
  await uploadPendingRuns();
  expect(mockServer.size).toBe(1);
});

test('no room on the phone: saved when online, and says so when it could be saved nowhere', async () => {
  const full = () => jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error('disk full'));
  full();
  expect(await saveRun(input())).toMatchObject({ run: { distance_km: 5 } });
  full();
  mockMode = 'offline';
  await expect(saveRun(input())).rejects.toThrow('Check your internet');
});

test('runs an older version of the app left behind are found', async () => {
  jest.resetModules();
  const old = { ...input(), id: 'local_1_abc', user_id: 'ana', created_at: 'x', updated_at: 'x' };
  const storage = require('@react-native-async-storage/async-storage');
  await storage.setItem('@runner:local_runs', JSON.stringify([old]));
  const found = await require('../pendingRuns').getPendingRuns('ana');
  expect(found).toEqual([{ ...input(), user_id: 'ana', id: expect.stringMatching(/^0{8}-/) }]);
  expect(await storage.getItem('@runner:local_runs')).toBeNull();
});
