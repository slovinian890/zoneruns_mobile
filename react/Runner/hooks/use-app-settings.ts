import { useSyncExternalStore } from 'react';

import { getAppSettings, subscribeToAppSettings, type AppSettings } from '@/services/appSettings';

/** Settings screen preferences; re-renders when one of them changes. */
export const useAppSettings = (): AppSettings =>
  useSyncExternalStore(subscribeToAppSettings, getAppSettings, getAppSettings);
