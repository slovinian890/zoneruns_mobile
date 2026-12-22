/**
 * Drop-in for the expo-haptics calls this app uses, silent when vibration is
 * turned off in Settings. Import this instead of expo-haptics.
 */
import * as ExpoHaptics from 'expo-haptics';

import { getAppSettings } from '@/services/appSettings';

export { ImpactFeedbackStyle, NotificationFeedbackType } from 'expo-haptics';

async function playIfEnabled(play: () => Promise<void>): Promise<void> {
  if (!getAppSettings().haptics) return;
  try {
    await play();
  } catch {
    // No vibration motor (simulator, web): nothing to do.
  }
}

export const selectionAsync = () => playIfEnabled(ExpoHaptics.selectionAsync);

export const impactAsync = (style?: ExpoHaptics.ImpactFeedbackStyle) =>
  playIfEnabled(() => ExpoHaptics.impactAsync(style));

export const notificationAsync = (type?: ExpoHaptics.NotificationFeedbackType) =>
  playIfEnabled(() => ExpoHaptics.notificationAsync(type));
