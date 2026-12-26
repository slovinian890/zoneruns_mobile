/** Whom the signed-in runner follows, kept in memory: names in lists show "Running" only for them. */
import { supabase, watchSignedInUser } from './supabase';

const MAX_AGE_MS = 5 * 60 * 1000;
/** The server gives 1000 rows at most. */
const PAGE_SIZE = 1000;

let myId: string | null = null;
let followed: ReadonlySet<string> = new Set();
let loadedAt = 0;
let isLoading = false;
/** Counts up when the list changes here, so an answer from before that isn't used. */
let version = 0;
let isWatching = false;
const listeners = new Set<() => void>();

function publish(next: ReadonlySet<string>) {
  followed = next;
  listeners.forEach((listener) => listener());
}

async function load(userId: string): Promise<Set<string> | null> {
  const ids = new Set<string>();
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('followers')
      .select('following_id')
      .eq('follower_id', userId)
      .order('following_id')
      .range(from, from + PAGE_SIZE - 1);
    if (error) return null;
    data.forEach(({ following_id }) => ids.add(following_id));
    if (data.length < PAGE_SIZE) return ids;
  }
}

/** Loads the list when it's missing or old. Without internet the old one stays, and the next call tries again. */
export async function refreshFollowedRunners(): Promise<void> {
  if (!myId || isLoading || Date.now() - loadedAt < MAX_AGE_MS) return;
  isLoading = true;
  const asked = version;
  const answer = await load(myId).catch(() => null);
  isLoading = false;
  if (asked !== version) return refreshFollowedRunners();
  if (!answer) return;
  loadedAt = Date.now();
  publish(answer);
}

/** For right after following, unfollowing or blocking someone. */
export function rememberFollowing(userId: string, isFollowing: boolean): void {
  version++;
  const next = new Set(followed);
  if (isFollowing) next.add(userId);
  else next.delete(userId);
  publish(next);
}

/** Null until the list is loaded: before that, nobody can be said not to be followed. */
export const getFollowedRunners = (): ReadonlySet<string> | null => (loadedAt > 0 ? followed : null);

/** Runners this one follows, and themselves. */
export const isFollowedOrMe = (userId: string): boolean => userId === myId || followed.has(userId);

export function subscribeToFollowedRunners(listener: () => void): () => void {
  listeners.add(listener);
  if (!isWatching) {
    isWatching = true;
    watchSignedInUser((userId) => {
      if (userId === myId) return;
      myId = userId;
      version++;
      loadedAt = 0;
      publish(new Set());
      void refreshFollowedRunners();
    });
  }
  return () => {
    listeners.delete(listener);
  };
}
