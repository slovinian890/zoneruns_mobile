/** Runs the real supabase-js against a phone that is online, offline, or refused by the server. */
import NetInfo from '@react-native-community/netinfo';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

import { keepSignedInOffline, readSavedSession, RENEW_TIMEOUT_MS, sessionStorageKey, watchSession } from '../savedSession';

jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { fetch: jest.fn() } }));

const URL = 'https://abcdefgh.supabase.co';
const KEY = sessionStorageKey(URL);

const makeSession = (secondsLeft: number, access_token = 'saved-token') => ({
  access_token,
  refresh_token: 'refresh',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + secondsLeft,
  user: { id: 'runner-1', aud: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '' },
});

const noInternet = () => Promise.reject(new TypeError('Network request failed'));
const answer = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

const clients: SupabaseClient[] = [];

function startApp(session: object | null, fetchMock: jest.Mock) {
  const saved = new Map<string, string>(session ? [[KEY, JSON.stringify(session)]] : []);
  const storage = {
    getItem: async (key: string) => saved.get(key) ?? null,
    setItem: async (key: string, value: string) => void saved.set(key, value),
    removeItem: async (key: string) => void saved.delete(key),
  };
  const client = createClient(URL, 'anon-key', {
    auth: { storage, storageKey: KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    global: { fetch: fetchMock },
  });
  clients.push(client);
  keepSignedInOffline(client, storage, KEY);
  const seen: (string | null)[] = [];
  const stop = watchSession(client, () => readSavedSession(storage, KEY), (s: Session | null) => seen.push(s?.user.id ?? null));
  return { client, saved, seen, stop };
}

const setConnection = (isConnected: boolean, isInternetReachable: boolean | null) =>
  jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected, isInternetReachable } as never);

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(async () => {
  for (const client of clients.splice(0)) await client.auth.stopAutoRefresh();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('uses the same place as supabase-js, so nobody gets signed out by the update', () => {
  const client = createClient(URL, 'anon-key', { auth: { persistSession: false, autoRefreshToken: false } });
  expect((client.auth as unknown as { storageKey: string }).storageKey).toBe(KEY);
});

test('offline with an old sign-in: still signed in, at once, and never signed out later', async () => {
  setConnection(false, false);
  const { client, seen, saved } = startApp(makeSession(-7200), jest.fn(noInternet));

  const { data } = await client.auth.getSession();
  expect(data.session?.user.id).toBe('runner-1');

  // Past the 25 seconds after which supabase-js says "no session".
  await jest.advanceTimersByTimeAsync(60_000);
  expect(seen).toEqual(['runner-1']);
  expect(saved.has(KEY)).toBe(true);
});

test('offline, a request fails quickly instead of waiting for the sign-in', async () => {
  setConnection(false, false);
  const { client } = startApp(makeSession(-7200), jest.fn(noInternet));
  const { error } = await client.from('runs').select();
  expect(error?.message).toContain('Network request failed');
});

test('signal without working data: gives up waiting and stays signed in', async () => {
  setConnection(true, null);
  const { client } = startApp(makeSession(-7200), jest.fn(() => new Promise(() => {})));
  const asked = client.auth.getSession();
  await jest.advanceTimersByTimeAsync(RENEW_TIMEOUT_MS);
  expect((await asked).data.session?.user.id).toBe('runner-1');
});

test('back online: the sign-in is renewed', async () => {
  setConnection(false, false);
  const fetchMock = jest.fn(noInternet);
  const { client } = startApp(makeSession(-7200), fetchMock);
  await jest.advanceTimersByTimeAsync(40_000);

  setConnection(true, true);
  fetchMock.mockImplementation((() => answer(200, makeSession(3600, 'new-token'))) as never);
  // supabase-js may be in a pause of up to 13 seconds between two tries.
  await jest.advanceTimersByTimeAsync(15_000);
  expect((await client.auth.getSession()).data.session?.access_token).toBe('new-token');
});

test('refused by the server: really signed out', async () => {
  setConnection(true, true);
  const refuse = jest.fn(() => answer(400, { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' }));
  const { client, seen, saved } = startApp(makeSession(-7200), refuse);
  await jest.advanceTimersByTimeAsync(5_000);
  expect((await client.auth.getSession()).data.session).toBeNull();
  expect(seen.at(-1)).toBeNull();
  expect(saved.has(KEY)).toBe(false);
});

test('never signed in: says so', async () => {
  setConnection(false, false);
  const { client, seen } = startApp(null, jest.fn(noInternet));
  expect((await client.auth.getSession()).data.session).toBeNull();
  await jest.advanceTimersByTimeAsync(100);
  expect(seen).toEqual([null]);
});
