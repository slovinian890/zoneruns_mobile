/**
 * Who is running right now, of the people this runner follows.
 *
 * Deliberately a Realtime Presence channel, not a DB column: it's tied to the
 * phone's connection, so nobody stays "running" after their app crashed or lost
 * the internet. The song a runner plays on Spotify travels with it.
 *
 * The app has one channel, both for watching others and for its own run.
 * Supabase gives out the same channel for the same name anyway, so two users of
 * it would get in each other's way: the second subscribe() is ignored, and the
 * first one to leave takes the channel from the other.
 */
import type { RealtimeChannel } from '@supabase/supabase-js';

import { isFollowedOrMe, refreshFollowedRunners, subscribeToFollowedRunners } from './followedRunners';
import type { SpotifyTrack } from './spotifyService';
import { supabase } from './supabase';

const RUNNING_TOPIC = 'running-presence';

interface RunningPresence {
  user_id: string;
  track?: SpotifyTrack;
}

export interface RunningNow {
  track: SpotifyTrack | null;
}

let channel: RealtimeChannel | null = null;
/** What this phone tells the others. Null when it isn't on a run. */
let mine: RunningPresence | null = null;
let running: ReadonlyMap<string, RunningNow> = new Map();
const listeners = new Set<() => void>();

function readChannel(from: RealtimeChannel) {
  const next = new Map<string, RunningNow>();
  for (const presences of Object.values(from.presenceState<RunningPresence>())) {
    for (const { user_id, track } of presences) {
      if (isFollowedOrMe(user_id)) next.set(user_id, { track: track ?? null });
    }
  }
  running = next;
  listeners.forEach((listener) => listener());
}

/** Joins once and stays: names that show who's running are on nearly every screen. */
function join() {
  if (channel) return;
  const joined = supabase.channel(RUNNING_TOPIC);
  channel = joined;
  joined
    .on('presence', { event: 'sync' }, () => {
      readChannel(joined);
      void refreshFollowedRunners();
    })
    .subscribe((status) => {
      // Also after every reconnect, when the server has forgotten this phone.
      if (status === 'SUBSCRIBED') tellOthers();
    });
  subscribeToFollowedRunners(() => readChannel(joined));
}

function tellOthers() {
  // Before it's joined there's nothing to do: subscribe() above calls this again.
  if (mine && channel?.state === 'joined') void channel.track(mine);
}

/** Shows this runner as running, until stopTrackingRunning() gets the same run back. */
export function startTrackingRunning(userId: string): RunningPresence {
  const run = { user_id: userId };
  mine = run;
  join();
  tellOthers();
  return run;
}

/** Changes the song, or takes it away with null. */
export function updateRunningTrack(run: RunningPresence, userId: string, track: SpotifyTrack | null): void {
  // Spotify may answer after the run has ended.
  if (mine !== run) return;
  run.user_id = userId;
  run.track = track ?? undefined;
  tellOthers();
}

export function stopTrackingRunning(run: RunningPresence): void {
  if (mine !== run) return;
  mine = null;
  if (channel?.state === 'joined') void channel.untrack();
}

/** Followed runners on a run, and this one, by user id. A new map after every change. */
export const getRunningNow = (): ReadonlyMap<string, RunningNow> => running;

export function subscribeToRunningNow(listener: () => void): () => void {
  listeners.add(listener);
  join();
  return () => {
    listeners.delete(listener);
  };
}
