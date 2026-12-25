/**
 * Runs that are finished but not on the server yet. Every run is kept here
 * from the moment it ends until the server has it, so it can't get lost.
 * Each has its own entry: one long run can take half a megabyte, and Android
 * can't read an entry back that is over two.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';

import type { CreateRunInput } from './supabase';

export interface PendingRun extends CreateRunInput {
  /** The id it will have on the server too, so sending it twice can't make two runs. */
  id: string;
  user_id: string;
}

const PREFIX = '@runner:pending_run:';
/** Where older versions of the app kept them, all in one list. */
const OLD_KEY = '@runner:local_runs';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function subscribeToPendingRuns(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const write = (run: PendingRun) => AsyncStorage.setItem(PREFIX + run.id, JSON.stringify(run));

export const toPendingRun = (userId: string, input: CreateRunInput): PendingRun => ({ ...input, id: randomUUID(), user_id: userId });

export async function keepRun(run: PendingRun): Promise<void> {
  await write(run);
  notify();
}

export async function dropPendingRun(id: string): Promise<void> {
  await AsyncStorage.removeItem(PREFIX + id);
  notify();
}

async function moveOldRuns(): Promise<void> {
  const saved = await AsyncStorage.getItem(OLD_KEY);
  if (!saved) return;
  const oldRuns: (PendingRun & { created_at?: string; updated_at?: string })[] = JSON.parse(saved);
  for (const { created_at, updated_at, ...run } of oldRuns) await write({ ...run, id: randomUUID() });
  await AsyncStorage.removeItem(OLD_KEY);
}

let movingOldRuns: Promise<void> | null = null;

/** One runner's waiting runs, newest first. Another account's runs wait until it signs in again. */
export async function getPendingRuns(userId: string): Promise<PendingRun[]> {
  movingOldRuns ??= moveOldRuns().catch((error) => console.warn('Could not move old runs:', error));
  await movingOldRuns;

  const keys = (await AsyncStorage.getAllKeys()).filter((key) => key.startsWith(PREFIX));
  const runs: PendingRun[] = [];
  for (const key of keys) {
    try {
      const run: PendingRun | null = JSON.parse((await AsyncStorage.getItem(key)) ?? 'null');
      if (run?.user_id === userId) runs.push(run);
    } catch (error) {
      console.warn('Could not read a waiting run:', error);
    }
  }
  const when = (run: PendingRun) => `${run.run_date} ${run.run_time ?? ''}`;
  return runs.sort((a, b) => when(b).localeCompare(when(a)));
}

/** For an account that is being deleted. */
export async function dropAllPendingRuns(userId: string): Promise<void> {
  for (const { id } of await getPendingRuns(userId)) await dropPendingRun(id);
}
