import type { getRunnerLook, rememberRunnerLook, requestRunnerLook, subscribeToRunnerLooks } from '../runnerLooks';

const mockRpc = jest.fn();
jest.mock('../supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

let looks: {
  getRunnerLook: typeof getRunnerLook;
  rememberRunnerLook: typeof rememberRunnerLook;
  requestRunnerLook: typeof requestRunnerLook;
  subscribeToRunnerLooks: typeof subscribeToRunnerLooks;
};
const maja = { id: 'maja', certified: true, frame: 'royal' };
const jan = { id: 'jan', certified: false, frame: null };
const settle = () => jest.advanceTimersByTimeAsync(1);
const askedFor = () => mockRpc.mock.calls.map(([, params]) => params.p_ids);

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockRpc.mockReset().mockResolvedValue({ data: [maja, jan], error: null });
  // A fresh memory for every test.
  jest.isolateModules(() => {
    looks = jest.requireActual('../runnerLooks');
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('asks once for everyone on the screen, and tells when the answer is there', async () => {
  const listener = jest.fn();
  looks.subscribeToRunnerLooks(listener);
  ['maja', 'jan', 'maja'].forEach(looks.requestRunnerLook);
  expect(looks.getRunnerLook('maja')).toBeUndefined();
  await settle();
  expect(mockRpc).toHaveBeenCalledWith('get_runner_looks', { p_ids: ['maja', 'jan'] });
  expect(mockRpc).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(looks.getRunnerLook('maja')).toEqual({ certified: true, frame: 'royal' });
  expect(looks.getRunnerLook('jan')).toEqual({ certified: false, frame: null });
});

it('remembers the answer for a few minutes', async () => {
  looks.requestRunnerLook('maja');
  await settle();
  const before = looks.getRunnerLook('maja');
  looks.requestRunnerLook('maja');
  await settle();
  expect(mockRpc).toHaveBeenCalledTimes(1);

  await jest.advanceTimersByTimeAsync(6 * 60 * 1000);
  looks.requestRunnerLook('maja');
  await settle();
  expect(mockRpc).toHaveBeenCalledTimes(2);
  // Nothing changed, so rows have no reason to draw again.
  expect(looks.getRunnerLook('maja')).toBe(before);
});

it('asks for at most 200 at once, which is what the server answers', async () => {
  const ids = Array.from({ length: 250 }, (_, i) => `runner-${i}`);
  ids.forEach(looks.requestRunnerLook);
  await settle();
  expect(askedFor().map((asked) => asked.length)).toEqual([200, 50]);
});

it.each([
  ['the server answers with an error', () => mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } })],
  ['the call itself breaks', () => mockRpc.mockRejectedValueOnce(new Error('offline'))],
])('stays unknown and is asked for again when %s', async (_, breakIt) => {
  breakIt();
  looks.requestRunnerLook('maja');
  await settle();
  expect(looks.getRunnerLook('maja')).toBeUndefined();
  looks.requestRunnerLook('maja');
  await settle();
  expect(looks.getRunnerLook('maja')).toEqual({ certified: true, frame: 'royal' });
});

it('takes over a look that was just saved', async () => {
  const listener = jest.fn();
  const stop = looks.subscribeToRunnerLooks(listener);
  looks.rememberRunnerLook('me', { certified: true, frame: 'aurora' });
  expect(looks.getRunnerLook('me')).toEqual({ certified: true, frame: 'aurora' });
  expect(listener).toHaveBeenCalledTimes(1);
  stop();
  looks.rememberRunnerLook('me', { certified: true, frame: null });
  expect(looks.getRunnerLook('me')).toEqual({ certified: true, frame: null });
  expect(listener).toHaveBeenCalledTimes(1);
});
