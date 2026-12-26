/**
 * The iPhone Live Activity of a run: the card on the lock screen and in the
 * Dynamic Island. The card itself is Swift (targets/live-run), and
 * modules/live-run-activity shows it. Does nothing on Android or when the
 * installed app was built without it.
 */
import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

import { CARD_MAP, makeCardMap, type CardMapInput, type MapPoint, type MapShape } from './runCardMap';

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
  /** How much of the way back is done, from 0 to TRAIL_STEPS. */
  progress: number;
  isLoopClosed: boolean;
  isPaused: boolean;
  isOffline: boolean;
  /** Paused by the runner, who can end the run from the card then. */
  canEnd: boolean;
  /** The runner's tiles, "#4FC3F7". More than one for a skin. */
  colors: string[];
  /** The Premium look, with a map of the run. */
  isMap: boolean;
  /** Name of the newest map. Empty until there is one. */
  picture: string;
  /** "Run saved". Empty while the run goes on. */
  title: string;
  /** "Switch on Competitive to take tiles" */
  action: string;
}

/** Small hexagons on the card. The same in targets/live-run/LiveRunWidget.swift. */
export const TRAIL_STEPS = 16;

export type RunCardButton = 'onPause' | 'onResume' | 'onStop';

interface LiveRunActivityModule {
  start(state: RunCardState): Promise<void>;
  update(state: RunCardState): Promise<void>;
  /** Keeps the card for so many minutes, or until `end` when that's 0. */
  finish(state: RunCardState, minutes: number): Promise<void>;
  end(): Promise<void>;
  /** The picture's name, or null when the app and the card share no folder. */
  saveMap(map: { width: number; height: number; ground: string; shapes: MapShape[] }): Promise<string | null>;
  addListener(event: RunCardButton, listener: () => void): { remove: () => void };
}

/** Numbers change with every step, and each redraw costs battery. */
export const MIN_UPDATE_GAP_MS = 5_000;
/** The card says "check your run" after 3 minutes without news, so a runner who stands still sends some too. */
export const HEARTBEAT_MS = 30_000;
export const MAP_GAP_MS = 10_000;
/** A map with all its streets is better than a newer one without them, but not for longer than this. */
export const KEEP_STREETS_MS = 60_000;
/** How long a finished run stays on the lock screen. */
const KEEP_FINISHED_MIN = 4;

const native = Platform.OS === 'ios' ? requireOptionalNativeModule<LiveRunActivityModule>('LiveRunActivity') : null;

let shown: RunCardState | null = null;
let shownAt = 0;
/** The card of a run that is over, still on the lock screen. */
let hasFinishedCard = false;
/** One after the other, so an older state can't arrive last. */
let queue: Promise<void> = Promise.resolve();

function send(call: () => Promise<void>): Promise<void> {
  queue = queue.then(call).catch((error) => console.warn('Live Activity:', error));
  return queue;
}

function isWorthSending(next: RunCardState, now: number): boolean {
  if (!shown) return true;
  if (
    next.isPaused !== shown.isPaused ||
    next.isLoopClosed !== shown.isLoopClosed ||
    next.isOffline !== shown.isOffline ||
    next.canEnd !== shown.canEnd
  ) {
    return true;
  }
  if (now - shownAt < MIN_UPDATE_GAP_MS) return false;
  return (
    now - shownAt >= HEARTBEAT_MS ||
    next.distance !== shown.distance ||
    next.tiles !== shown.tiles ||
    next.hint !== shown.hint ||
    next.progress !== shown.progress ||
    next.picture !== shown.picture
  );
}

/** Puts the card up for a new run, then keeps it up to date. Fine to call every second. */
export function showRunCard(state: RunCardState): void {
  if (!native) return;
  const now = Date.now();
  if (!isWorthSending(state, now)) return;
  const isNew = !shown;
  hasFinishedCard = false;
  shown = state;
  shownAt = now;
  void send(() => (isNew ? native.start(state) : native.update(state)));
}

export function removeRunCard(): void {
  if (!native || !shown) return;
  shown = null;
  void send(() => native.end());
}

/** The run is over and on its way to the server. */
export function showRunCardSaving(state: RunCardState): void {
  if (!native || !shown) return;
  // From here on it's no longer the card of a run that goes on, so nothing else changes or removes it.
  shown = null;
  hasFinishedCard = true;
  void send(() => native.update(state));
}

/** What became of the run. `canClose` is false while the runner still has something to do about it. */
export function finishRunCard(state: RunCardState, canClose: boolean): void {
  if (!native || !hasFinishedCard) return;
  void send(() => native.finish(state, canClose ? KEEP_FINISHED_MIN : 0));
}

/** They have seen it in the app, so it can leave the lock screen. */
export function removeFinishedRunCard(): void {
  if (!native || !hasFinishedCard) return;
  hasFinishedCard = false;
  void send(() => native.end());
}

// ── The map ──

let picture = '';
/** The first point of the run it shows, which no other run shares. */
let pictureOf: MapPoint | null = null;
let hasStreets = false;
let pictureAt = 0;
let nextMapAt = 0;
let drawing: Promise<void> | null = null;
/** Without the shared folder the card can't get at the map. */
let canShareMaps = true;

async function drawMap(input: CardMapInput): Promise<void> {
  try {
    const map = await makeCardMap(input);
    if (!native || !map) return;
    const { ground, shapes, isComplete } = map;
    const name = await native.saveMap({ ...CARD_MAP, ground, shapes });
    canShareMaps = name !== null;
    // A new run may have started meanwhile.
    if (!name || pictureOf !== input.route[0]) return;
    if (picture && hasStreets && !isComplete && Date.now() - pictureAt < KEEP_STREETS_MS) return;
    picture = name;
    hasStreets = isComplete;
    pictureAt = Date.now();
  } catch (error) {
    console.warn('Run map:', error);
  }
}

/** The newest map of this run, and starts on the next one when it's time. Null when this phone can't show any. */
export function getRunCardMap(input: CardMapInput): string | null {
  if (!native || !canShareMaps) return null;
  const start = input.route[0] ?? null;
  if (start !== pictureOf) {
    pictureOf = start;
    picture = '';
    nextMapAt = 0;
  }
  if (start && !drawing && Date.now() >= nextMapAt) {
    nextMapAt = Date.now() + MAP_GAP_MS;
    drawing = drawMap(input).finally(() => {
      drawing = null;
    });
  }
  return picture;
}

export function onRunCardButton(button: RunCardButton, listener: () => void): void {
  native?.addListener(button, listener);
}
