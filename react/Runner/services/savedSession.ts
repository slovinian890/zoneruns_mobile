/**
 * Keeps a runner signed in while the phone has no internet.
 *
 * A sign-in has to be renewed about every hour. Without internet supabase-js
 * tries for some 25 seconds, holds up every other request meanwhile, and then
 * reports "no session", although the sign-in is still saved on the phone. The
 * app must not take that for signed out: what's saved decides. When a sign-in
 * really ends, supabase-js removes the saved one and sends SIGNED_OUT.
 */
import NetInfo from '@react-native-community/netinfo';
import type { AuthChangeEvent, Session, SupabaseClient } from '@supabase/supabase-js';

/** Signal without working data can look like being online, so don't wait forever. */
export const RENEW_TIMEOUT_MS = 8_000;

/** supabase-js itself renews a session that ends within this time. */
const RENEW_BEFORE_MS = 90_000;

interface SessionStorage {
  getItem: (key: string) => Promise<string | null>;
}

/** Where supabase-js saves the session by default. Any other name would sign everyone out once. */
export const sessionStorageKey = (supabaseUrl: string): string =>
  `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;

async function isOffline(): Promise<boolean> {
  try {
    const { isConnected, isInternetReachable } = await NetInfo.fetch();
    return isConnected === false || isInternetReachable === false;
  } catch {
    return false;
  }
}

/** The sign-in saved on the phone, even when it has to be renewed. */
export async function readSavedSession(storage: SessionStorage, storageKey: string): Promise<Session | null> {
  try {
    const saved: Session | null = JSON.parse((await storage.getItem(storageKey)) ?? 'null');
    return saved?.user && saved.access_token && saved.refresh_token ? saved : null;
  } catch {
    return null;
  }
}

/** Makes `client.auth.getSession()` answer with the saved session when it can't be renewed now. */
export function keepSignedInOffline(client: SupabaseClient, storage: SessionStorage, storageKey: string): void {
  const renewSession = client.auth.getSession.bind(client.auth);

  const readSaved = () => readSavedSession(storage, storageKey);

  client.auth.getSession = async () => {
    const saved = await readSaved();
    const isExpired = !!saved?.expires_at && saved.expires_at * 1000 - Date.now() < RENEW_BEFORE_MS;
    if (!saved || !isExpired) return renewSession();
    if (await isOffline()) return { data: { session: saved }, error: null };

    let timer: ReturnType<typeof setTimeout> | undefined;
    const giveUp = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), RENEW_TIMEOUT_MS);
    });
    const renewed = await Promise.race([renewSession().catch(() => null), giveUp]);
    clearTimeout(timer);
    if (renewed?.data.session) return renewed;

    // Read again: it's gone if the server just refused it.
    const stillSaved = await readSaved();
    return stillSaved ? { data: { session: stillSaved }, error: null } : { data: { session: null }, error: null };
  };
}

/** Whether an auth event really says nobody is signed in, and not just "couldn't renew it now". */
const saysNothing = (event: AuthChangeEvent, session: Session | null): boolean => !session && event !== 'SIGNED_OUT';

/**
 * Calls back with who is signed in: at once with what's saved on the phone, then
 * on every change. If the server refuses the saved sign-in, SIGNED_OUT follows.
 * Returns a function that stops it.
 */
export function watchSession(
  client: SupabaseClient,
  readSaved: () => Promise<Session | null>,
  onSession: (session: Session | null) => void,
): () => void {
  let isStopped = false;
  let hasNews = false;

  const { data: listener } = client.auth.onAuthStateChange((event, session) => {
    if (saysNothing(event, session)) return;
    hasNews = true;
    onSession(session);
  });

  void readSaved().then((session) => {
    // An event that came in meanwhile is newer.
    if (!isStopped && !hasNews) onSession(session);
  });

  return () => {
    isStopped = true;
    listener.subscription.unsubscribe();
  };
}
