/**
 * Preferences from the Settings screen, stored on this phone only. Everything
 * here is about this device or a run recorded on it, so nothing needs a server
 * round-trip and it all works offline.
 *
 * Kept in memory so code outside React (haptics, starting a run) can read the
 * current value right away. Components use hooks/use-app-settings.ts instead.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const COUNTDOWN_OPTIONS = [0, 3, 5, 10] as const;
export type CountdownSeconds = (typeof COUNTDOWN_OPTIONS)[number];

export interface AppSettings {
  /** Seconds counted down between tapping Start run and recording. 0 = off. */
  countdownSeconds: CountdownSeconds;
  keepScreenOn: boolean;
  attackAlerts: boolean;
  /** Pushes for direct messages and group chats. */
  messageAlerts: boolean;
  /** Pushes for new followers, reactions and comments. */
  socialAlerts: boolean;
  /** Friends see the live "running now" badge (and Spotify track) during a run. */
  shareLiveRun: boolean;
  haptics: boolean;
  movingBackground: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  countdownSeconds: 0,
  keepScreenOn: true,
  attackAlerts: true,
  messageAlerts: true,
  socialAlerts: true,
  shareLiveRun: true,
  haptics: true,
  movingBackground: true,
};

export const APP_SETTINGS_KEY = '@runner:app_settings';

let current: AppSettings = DEFAULT_APP_SETTINGS;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish(next: AppSettings): void {
  current = next;
  listeners.forEach((listener) => listener());
}

/** Stored JSON may come from an older or newer version: keep only valid values. */
export function parseAppSettings(raw: string | null): AppSettings {
  const settings = { ...DEFAULT_APP_SETTINGS };
  if (!raw) return settings;

  let stored: Partial<Record<keyof AppSettings, unknown>> | null;
  try {
    stored = JSON.parse(raw);
  } catch {
    return settings;
  }
  if (typeof stored !== 'object' || stored === null) return settings;

  const { countdownSeconds, ...switches } = stored;
  const countdown = COUNTDOWN_OPTIONS.find((option) => option === countdownSeconds);
  if (countdown !== undefined) settings.countdownSeconds = countdown;

  for (const key of [
    'keepScreenOn',
    'attackAlerts',
    'messageAlerts',
    'socialAlerts',
    'shareLiveRun',
    'haptics',
    'movingBackground',
  ] as const) {
    const value = switches[key];
    if (typeof value === 'boolean') settings[key] = value;
  }
  return settings;
}

/** Reads the stored settings once; later calls return the same promise. */
export function loadAppSettings(): Promise<void> {
  loading ??= AsyncStorage.getItem(APP_SETTINGS_KEY)
    .then((raw) => publish(parseAppSettings(raw)))
    .catch((error) => console.warn('Could not load settings, using defaults:', error));
  return loading;
}

export const getAppSettings = (): AppSettings => current;

export async function updateAppSettings(change: Partial<AppSettings>): Promise<void> {
  // Otherwise a load still in flight would overwrite this change.
  await loadAppSettings();
  publish({ ...current, ...change });
  try {
    await AsyncStorage.setItem(APP_SETTINGS_KEY, JSON.stringify(current));
  } catch (error) {
    console.warn('Could not save settings:', error);
  }
}

export function subscribeToAppSettings(listener: () => void): () => void {
  listeners.add(listener);
  void loadAppSettings();
  return () => {
    listeners.delete(listener);
  };
}
