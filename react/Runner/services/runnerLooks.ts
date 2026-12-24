/**
 * Who is certified (has Premium) and which photo frame they wear, for people
 * in lists. Rows ask one by one; the questions of one moment go to the server
 * together, and the answers are kept for a few minutes.
 */

import { supabase } from './supabase';

export interface RunnerLook {
  certified: boolean;
  /** Slug of the photo frame. Null without one, and without Premium. */
  frame: string | null;
}

const MAX_AGE_MS = 5 * 60 * 1000;
/** The server answers for 200 at most. */
const BATCH_SIZE = 200;

const known = new Map<string, { look: RunnerLook; loadedAt: number }>();
/** Asked for, not answered yet. */
const pending = new Set<string>();
let nextBatch: string[] = [];
const listeners = new Set<() => void>();

export const getRunnerLook = (userId: string): RunnerLook | undefined => known.get(userId)?.look;

export function subscribeToRunnerLooks(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function store(userId: string, { certified, frame }: RunnerLook) {
  const before = known.get(userId)?.look;
  // The same object when nothing changed, so nothing is drawn again.
  const look = before && before.certified === certified && before.frame === frame ? before : { certified, frame };
  known.set(userId, { look, loadedAt: Date.now() });
}

/** For a look that was just loaded or saved some other way. */
export function rememberRunnerLook(userId: string, look: RunnerLook): void {
  store(userId, look);
  listeners.forEach((listener) => listener());
}

async function loadBatch(userIds: string[]) {
  try {
    const { data, error } = await supabase.rpc('get_runner_looks', { p_ids: userIds });
    if (error) {
      console.warn('get_runner_looks error:', error.message);
      return;
    }
    (data as ({ id: string } & RunnerLook)[]).forEach(({ id, ...look }) => store(id, look));
    listeners.forEach((listener) => listener());
  } catch (e) {
    console.warn('get_runner_looks exception:', e);
  } finally {
    // Without an answer they stay unknown, and the next row that shows them asks again.
    userIds.forEach((id) => pending.delete(id));
  }
}

function loadNextBatch() {
  const userIds = nextBatch;
  nextBatch = [];
  for (let start = 0; start < userIds.length; start += BATCH_SIZE) {
    void loadBatch(userIds.slice(start, start + BATCH_SIZE));
  }
}

/** Loads this look unless it's known already. getRunnerLook() has it once the subscribers are called. */
export function requestRunnerLook(userId: string): void {
  const answer = known.get(userId);
  if (pending.has(userId) || (answer && Date.now() - answer.loadedAt < MAX_AGE_MS)) return;
  pending.add(userId);
  nextBatch.push(userId);
  if (nextBatch.length === 1) setTimeout(loadNextBatch, 0);
}
