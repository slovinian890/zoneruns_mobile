/**
 * The guided tour for new runners: a short intro, then the buttons on every tab
 * one by one. It opens by itself for an account that hasn't run yet, once per
 * account on this phone, and again from Settings.
 *
 * Kept outside React because the questions for location and notifications wait
 * for it: a runner should know what the app is before their phone asks.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from './supabase';

/** 'checking' until it's known who is signed in and whether they need the tour. */
export type TourPhase = 'checking' | 'intro' | 'steps' | 'over';

const SEEN_PREFIX = '@runner:tour_seen:';
/** On bad internet the app must not wait for this check. The tour then comes on a later start. */
const CHECK_TIMEOUT_MS = 5000;

let phase: TourPhase = 'checking';
let userId: string | null = null;
const listeners = new Set<() => void>();

export const getTourPhase = (): TourPhase => phase;

function setPhase(next: TourPhase): void {
  if (next === phase) return;
  phase = next;
  [...listeners].forEach((listener) => listener());
}

export function subscribeToTour(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Resolves once the intro is behind the runner, or the whole tour is. Right away when there is none. */
export function whenTourIsPast(part: 'intro' | 'steps'): Promise<void> {
  const isPast = () => phase === 'over' || (part === 'intro' && phase === 'steps');
  if (isPast()) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = subscribeToTour(() => {
      if (!isPast()) return;
      unsubscribe();
      resolve();
    });
  });
}

const markSeen = (id: string) =>
  AsyncStorage.setItem(SEEN_PREFIX + id, '1').catch(() => {
    // Worst case the tour comes once more.
  });

async function needsTour(id: string): Promise<boolean> {
  try {
    if (await AsyncStorage.getItem(SEEN_PREFIX + id)) return false;
    const { count, error } = await supabase
      .from('runs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', id);
    if (error || count === null) return false;
    if (count > 0) void markSeen(id);
    return count === 0;
  } catch (error) {
    console.warn('needsTour error:', error);
    return false;
  }
}

/** Call with who is signed in, on every change. */
export async function checkTourFor(id: string | null): Promise<void> {
  // The same runner is reported again whenever their session is refreshed.
  if (id === userId) return;
  userId = id;
  setPhase('checking');
  if (!id) return;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const isNew = await Promise.race([
    needsTour(id),
    new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), CHECK_TIMEOUT_MS);
    }),
  ]);
  clearTimeout(timer);
  if (userId === id && phase === 'checking') setPhase(isNew ? 'intro' : 'over');
}

export const startTour = (): void => setPhase('intro');
export const showTourSteps = (): void => setPhase('steps');

/** Also for skipping it. */
export function endTour(): void {
  if (userId) void markSeen(userId);
  setPhase('over');
}
