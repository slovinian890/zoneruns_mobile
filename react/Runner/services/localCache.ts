import AsyncStorage from '@react-native-async-storage/async-storage';

const PREFIX = '@runner:cache:';

/**
 * Generic last-known-value cache for screen data (run history, feed posts,
 * profile, follow lists, …). Same idea as the per-field caches in
 * statsService/profileService/locationTask — paint whatever we last fetched
 * immediately so a tab doesn't sit on a blocking spinner every time its data
 * hasn't loaded yet in this app session (cold start, or the first visit to a
 * tab), while the real fetch underneath still runs and corrects it a moment
 * later. Not a replacement for that fetch — just removes the wait to see
 * *something*.
 */
export async function getCachedJSON<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(PREFIX + key);
    return raw !== null ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function setCachedJSON<T>(key: string, value: T): void {
  AsyncStorage.setItem(PREFIX + key, JSON.stringify(value)).catch(() => {
    // best-effort — a cache write failing shouldn't break the screen
  });
}
