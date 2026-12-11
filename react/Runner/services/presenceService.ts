import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { SpotifyTrack } from './spotifyService';

// ============================================
// LIVE "WHO'S RUNNING RIGHT NOW" PRESENCE
// ============================================
//
// Deliberately a Realtime Presence channel, not a DB column — presence is
// ephemeral and tied to the socket connection, so it self-heals the moment
// the app backgrounds, crashes, or loses connectivity mid-run. A persisted
// `is_running` flag would need its own cleanup job for exactly that case
// (there's already one of those categories of bug in this app's history —
// see the Ghost Run daily-limit memory — not worth repeating here).
//
// The same payload optionally carries what the runner's currently listening
// to on Spotify — piggybacking on this channel rather than a second one,
// since "is running" and "what they're playing while running" are the same
// live fact from a friend's point of view.

const RUNNING_TOPIC = 'running-presence';

interface RunningPresencePayload {
  user_id: string;
  track?: SpotifyTrack;
}

export interface RunningFriend {
  track: SpotifyTrack | null;
}

/**
 * Join the shared presence channel and mark the current user as running.
 * Keep the returned channel around — pass it to updateRunningTrack as the
 * now-playing track changes, and to stopTrackingRunning when the run ends
 * (including on unmount, in case the screen closes mid-run).
 */
export const startTrackingRunning = (userId: string): RealtimeChannel => {
  const channel = supabase.channel(RUNNING_TOPIC, {
    config: { presence: { key: userId } },
  });
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      channel.track({ user_id: userId } satisfies RunningPresencePayload);
    }
  });
  return channel;
};

/** Re-tracks with an updated now-playing track (or clears it with null). */
export const updateRunningTrack = (channel: RealtimeChannel, userId: string, track: SpotifyTrack | null): void => {
  channel.track({ user_id: userId, track: track ?? undefined } satisfies RunningPresencePayload);
};

export const stopTrackingRunning = (channel: RealtimeChannel): void => {
  supabase.removeChannel(channel);
};

/**
 * Subscribe purely to read who else is currently running — calls onChange
 * with every running user id mapped to their live status (including
 * what they're listening to, if anything) every time presence changes.
 */
export const subscribeToRunningFriends = (
  onChange: (runningFriends: Map<string, RunningFriend>) => void
): RealtimeChannel => {
  // This side never calls track() — it only reads presence, so no key needed.
  const channel = supabase.channel(RUNNING_TOPIC);

  const emit = () => {
    const state = channel.presenceState<RunningPresencePayload>();
    const running = new Map<string, RunningFriend>();
    Object.values(state).forEach((presences) => {
      presences.forEach((p) => running.set(p.user_id, { track: p.track ?? null }));
    });
    onChange(running);
  };

  channel.on('presence', { event: 'sync' }, emit).subscribe();
  return channel;
};

export const unsubscribeFromRunningFriends = (channel: RealtimeChannel): void => {
  supabase.removeChannel(channel);
};
