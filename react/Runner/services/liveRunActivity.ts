/**
 * The iPhone Live Activity of a run: the card on the lock screen and in the
 * Dynamic Island. The card itself is Swift (targets/live-run), and
 * modules/live-run-activity shows it. Does nothing on Android or when the
 * installed app was built without it.
 */
import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

export interface RunCardState {
  /** When the run started, moved later by every pause: the card counts the time from here by itself. */
  startedAtMs: number;
  elapsedSeconds: number;
  /** "3.42" */
  distance: string;
  /** "5:12" */
  pace: string;
  tiles: number;
  /** "1.3 km back to your start" */
  hint: string;
  isLoopClosed: boolean;
  isPaused: boolean;
}

interface LiveRunActivityModule {
  start(state: RunCardState): Promise<void>;
  update(state: RunCardState): Promise<void>;
  end(): Promise<void>;
  addListener(event: 'onPause' | 'onResume', listener: () => void): { remove: () => void };
}

/** Numbers change with every step, and each redraw costs battery. */
export const MIN_UPDATE_GAP_MS = 5_000;
/** The card says "check your run" after 3 minutes without news, so a runner who stands still sends some too. */
export const HEARTBEAT_MS = 30_000;

const native = Platform.OS === 'ios' ? requireOptionalNativeModule<LiveRunActivityModule>('LiveRunActivity') : null;

let shown: RunCardState | null = null;
let shownAt = 0;
/** One after the other, so an older state can't arrive last. */
let queue: Promise<void> = Promise.resolve();

function send(call: () => Promise<void>): Promise<void> {
  queue = queue.then(call).catch((error) => console.warn('Live Activity:', error));
  return queue;
}

function isWorthSending(next: RunCardState, now: number): boolean {
  if (!shown) return true;
  if (next.isPaused !== shown.isPaused || next.isLoopClosed !== shown.isLoopClosed) return true;
  if (now - shownAt < MIN_UPDATE_GAP_MS) return false;
  return (
    now - shownAt >= HEARTBEAT_MS ||
    next.distance !== shown.distance ||
    next.tiles !== shown.tiles ||
    next.hint !== shown.hint
  );
}

/** Puts the card up for a new run, then keeps it up to date. Fine to call every second. */
export function showRunCard(state: RunCardState): void {
  if (!native) return;
  const now = Date.now();
  if (!isWorthSending(state, now)) return;
  const isNew = !shown;
  shown = state;
  shownAt = now;
  void send(() => (isNew ? native.start(state) : native.update(state)));
}

export function removeRunCard(): void {
  if (!native || !shown) return;
  shown = null;
  void send(() => native.end());
}

export function onRunCardButton(button: 'onPause' | 'onResume', listener: () => void): void {
  native?.addListener(button, listener);
}
