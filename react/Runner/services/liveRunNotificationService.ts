/**
 * The run on the lock screen: distance, time, pace and tiles, with a button to
 * pause and resume it without unlocking the phone.
 *
 * - iPhone: a Live Activity, see services/liveRunActivity.ts. Its End button
 *   only shows once the run is paused, because a tap in a pocket would end it.
 * - Android: a media notification, the kind Spotify has, made with
 *   react-native-track-player. A silent, looping track is kept "playing" the
 *   whole run just to hold it open, and its buttons control the run. Crossing
 *   into a new tile flashes another title for a moment (see `buildTitle`).
 *   The library crashes on iOS as soon as it is imported, so it is only ever
 *   `require`d on Android (index.js does the same).
 */
import { Platform } from 'react-native';
import {
  finishRunCard,
  getRunCardMap,
  onRunCardButton,
  removeRunCard,
  showRunCard,
  showRunCardSaving,
  type RunCardState,
} from './liveRunActivity';
import type { CardMapInput } from './runCardMap';
import { formatTiles } from './tiles';

const IS_ANDROID = Platform.OS === 'android';

/** Lazy + Android-only so the native module is never touched on iOS. */
function trackPlayerModule(): typeof import('react-native-track-player') {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- must stay lazy, not a static import
  return require('react-native-track-player');
}

const SILENT_TRACK_ID = 'zoneruns-live-run';

type Listener = () => void;
const stopListeners = new Set<Listener>();
const pauseListeners = new Set<Listener>();
const resumeListeners = new Set<Listener>();

function addListener(set: Set<Listener>, cb: Listener) {
  set.add(cb);
  return { remove: () => set.delete(cb) };
}

onRunCardButton('onPause', () => pauseListeners.forEach((cb) => cb()));
onRunCardButton('onResume', () => resumeListeners.forEach((cb) => cb()));
onRunCardButton('onStop', () => stopListeners.forEach((cb) => cb()));

/** Fires when the user presses "Stop" on the notification (Android) or "End" on the card of a paused run (iPhone). */
export function addStopRunActionListener(onStop: Listener) {
  return addListener(stopListeners, onStop);
}

/** Fires when the user presses the lock-screen/notification "Pause" control. */
export function addPauseRunActionListener(onPause: Listener) {
  return addListener(pauseListeners, onPause);
}

/** Fires when the user presses the lock-screen/notification "Play/Resume" control. */
export function addResumeRunActionListener(onResume: Listener) {
  return addListener(resumeListeners, onResume);
}

let setupDone = false;
let trackLoaded = false;

/**
 * One-time player + media-session setup. Exported as the registered
 * playback service too (see index.js) so Android can re-run it to restore
 * the remote-control listeners if it ever has to cold-start the headless JS
 * task for this player (e.g. after the app process died while the run's
 * foreground service was still alive).
 */
async function ensureSetup(): Promise<void> {
  if (!IS_ANDROID || setupDone) return;
  setupDone = true;

  try {
    const { default: TrackPlayer, AppKilledPlaybackBehavior, Capability, Event } = trackPlayerModule();

    // autoUpdateMetadata (RNTP default: true) re-syncs the OS now-playing
    // display from the track's own metadata whenever playback state changes
    // (e.g. pressing Pause), clobbering the live-stats overlay below with
    // the track's original add()-time title/artist. Off, since this
    // overlay is the only thing that should ever drive the display.
    await TrackPlayer.setupPlayer({ autoUpdateMetadata: false });
    await TrackPlayer.updateOptions({
      capabilities: [Capability.Play, Capability.Pause, Capability.Stop],
      compactCapabilities: [Capability.Play, Capability.Pause, Capability.Stop],
      notificationCapabilities: [Capability.Play, Capability.Pause, Capability.Stop],
      android: {
        appKilledPlaybackBehavior: AppKilledPlaybackBehavior.StopPlaybackAndRemoveNotification,
      },
    });

    TrackPlayer.addEventListener(Event.RemotePlay, () => {
      TrackPlayer.play().catch(() => {});
      resumeListeners.forEach((cb) => cb());
    });
    TrackPlayer.addEventListener(Event.RemotePause, () => {
      TrackPlayer.pause().catch(() => {});
      pauseListeners.forEach((cb) => cb());
    });
    TrackPlayer.addEventListener(Event.RemoteStop, () => {
      stopListeners.forEach((cb) => cb());
    });
  } catch (e) {
    setupDone = false; // allow retry on the next run start
    console.warn('ensureSetup exception:', e);
  }
}

/** Registered as the TrackPlayer playback service in index.js. */
export const lockScreenPlaybackService = ensureSetup;

export type LiveRunStats = {
  distanceLabel: string;
  durationLabel: string;
  paceLabel: string;
  /** Unique hex tiles the GPS trail has crossed into so far this run. */
  hexCount: number;
  durationSeconds: number;
  /** When the run started, moved later by every pause. */
  startedAtMs: number;
  /** "1.3 km back to your start" */
  hint: string;
  isLoopClosed: boolean;
  /** How much of the way back is done, from 0 to TRAIL_STEPS. */
  progress: number;
  isOffline: boolean;
  isPausedByRunner: boolean;
  tileColors: string[];
  /** What to draw on the map, or null for the look without one. */
  map: CardMapInput | null;
};

/**
 * Picks the lock-screen title for the given stats/moment. `justCaptured` is
 * only ever passed for the single notification update fired the instant a
 * new hex is crossed (see index.tsx) — the regular 1s ticker overwrites it
 * right back to the normal title within a second either way, so this reads
 * as a brief celebratory flash without needing its own revert timer.
 */
function buildTitle(stats: LiveRunStats, opts?: { paused?: boolean; justCaptured?: boolean }): string {
  if (opts?.justCaptured) {
    return stats.hexCount > 0 && stats.hexCount % 10 === 0
      ? `🔥 ${stats.hexCount} tiles! Amazing!`
      : `🆕 New tile! ${stats.hexCount} so far`;
  }
  if (opts?.paused) return `⏸ Paused · ${formatTiles(stats.hexCount)}`;
  return `🔶 ${formatTiles(stats.hexCount)} · ⏱ ${stats.durationLabel}`;
}

/** What the card says at the bottom. The one with the map has room for a few words only. */
function describeRun({ hint, isLoopClosed, isOffline }: LiveRunStats, isPaused: boolean, isMap: boolean): string {
  if (isOffline) return isMap ? 'No internet' : 'No internet. Your run waits for it';
  if (isPaused) return isMap ? 'Paused' : 'Paused. Resume or end your run';
  if (isLoopClosed) return isMap ? 'Loop closed' : 'Loop closed. Stop to take what’s inside';
  return hint;
}

function toRunCard(stats: LiveRunStats, isPaused: boolean): RunCardState {
  const picture = stats.map && getRunCardMap(stats.map);
  const isMap = picture !== null;
  return {
    startedAtMs: stats.startedAtMs,
    elapsedSeconds: stats.durationSeconds,
    distance: stats.distanceLabel,
    pace: stats.paceLabel,
    tiles: stats.hexCount,
    hint: describeRun(stats, isPaused, isMap),
    progress: stats.progress,
    isLoopClosed: stats.isLoopClosed,
    isPaused,
    isOffline: stats.isOffline,
    canEnd: isPaused && stats.isPausedByRunner,
    colors: stats.tileColors,
    isMap,
    picture: picture ?? '',
    title: '',
    action: '',
  };
}

const ENDINGS = {
  saving: { title: 'Saving your run', action: '' },
  saved: { title: 'Run saved', action: 'Switch on Competitive to take tiles' },
  waiting: { title: 'Saved. Uploads when you’re online', action: '' },
  failed: { title: 'Your run isn’t saved yet', action: 'Open ZoneRuns to try again' },
};

/** Tells on the iPhone's lock screen how the end of the run goes: first 'saving', then one of the others. */
export function showRunEnding(stats: LiveRunStats, ending: keyof typeof ENDINGS): void {
  if (IS_ANDROID) return;
  const card = { ...toRunCard(stats, false), ...ENDINGS[ending] };
  if (ending === 'saving') showRunCardSaving(card);
  else finishRunCard(card, ending !== 'failed');
}

/** Puts the run on the lock screen, or updates it there. */
export async function showLiveRunNotification(
  stats: LiveRunStats,
  opts?: { paused?: boolean; justCaptured?: boolean },
): Promise<void> {
  if (IS_ANDROID) {
    try {
      await ensureSetup();
      const { default: TrackPlayer, RepeatMode } = trackPlayerModule();

      if (!trackLoaded) {
        trackLoaded = true;
        await TrackPlayer.add({
          id: SILENT_TRACK_ID,
          // Silent loop that only exists to keep the media session alive —
          // the metadata below is the actual user-facing content.
          url: require('../assets/audio/silence.wav'),
          artwork: require('../assets/images/icon.png'),
          title: 'ZoneRuns',
          artist: 'Run in progress',
          isLiveStream: true,
        });
        await TrackPlayer.setRepeatMode(RepeatMode.Track);
        await TrackPlayer.play();
      }

      // Lightweight metadata overlay — unlike updateMetadataForTrack(), this
      // doesn't replace the underlying player item, so it doesn't trigger a
      // brief reload/buffering transition on every tick.
      await TrackPlayer.updateNowPlayingMetadata({
        title: buildTitle(stats, opts),
        artist: `${stats.distanceLabel} km   ·   ${stats.paceLabel} min/km`,
        isLiveStream: true,
      });
    } catch (e) {
      console.warn('showLiveRunNotification exception:', e);
    }
    return;
  }

  showRunCard(toRunCard(stats, !!opts?.paused));
}

/** Keeps the Play/Pause icon of the Android notification right when the run is paused in the app. */
export async function setLiveRunPlaybackState(paused: boolean): Promise<void> {
  if (!IS_ANDROID) return;
  try {
    if (!trackLoaded) return;
    const { default: TrackPlayer } = trackPlayerModule();
    await (paused ? TrackPlayer.pause() : TrackPlayer.play());
  } catch (e) {
    console.warn('setLiveRunPlaybackState exception:', e);
  }
}

export async function dismissLiveRunNotification(): Promise<void> {
  if (IS_ANDROID) {
    try {
      trackLoaded = false;
      const { default: TrackPlayer } = trackPlayerModule();
      await TrackPlayer.reset();
    } catch (e) {
      console.warn('dismissLiveRunNotification exception:', e);
    }
    return;
  }

  removeRunCard();
}
