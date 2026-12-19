// Garmin sync plan, Phase 3 — whether the Apple Health import feature is
// turned on, and when it last checked. Separate from queue.ts (that's the
// runs themselves; this is just the on/off switch + status Profile shows).

import AsyncStorage from '@react-native-async-storage/async-storage';

const enabledKey = (userId: string) => `@runner:healthImportEnabled:${userId}`;
const lastCheckedKey = (userId: string) => `@runner:healthImportLastChecked:${userId}`;

export async function isHealthImportEnabled(userId: string): Promise<boolean> {
  return (await AsyncStorage.getItem(enabledKey(userId))) === 'true';
}

export async function setHealthImportEnabled(userId: string, enabled: boolean): Promise<void> {
  if (enabled) {
    await AsyncStorage.setItem(enabledKey(userId), 'true');
  } else {
    await AsyncStorage.removeItem(enabledKey(userId));
  }
}

export async function getLastCheckedAt(userId: string): Promise<string | null> {
  return AsyncStorage.getItem(lastCheckedKey(userId));
}

export async function setLastCheckedAt(userId: string, iso: string): Promise<void> {
  await AsyncStorage.setItem(lastCheckedKey(userId), iso);
}

export async function clearLastCheckedAt(userId: string): Promise<void> {
  await AsyncStorage.removeItem(lastCheckedKey(userId));
}
