/**
 * Registers this phone for the pushes switched on in Settings, and opens the
 * right screen when one is tapped, also when that tap started the app. Mounted
 * once at the app root, inside AuthGuard.
 */
import { useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';

import { useAppSettings } from '@/hooks/use-app-settings';
import { configureNotificationHandler, registerForPushes, unregisterFromPushes } from '@/services/notificationsService';
import { isOpenChat } from '@/services/openChat';
import { openPushTarget, pushTarget } from '@/services/pushRoutes';
import { watchSignedInUser } from '@/services/supabase';
import { whenTourIsPast } from '@/services/tour';

export function PushProvider({ children }: PropsWithChildren) {
  const [userId, setUserId] = useState<string | null>(null);
  const { attackAlerts, messageAlerts, socialAlerts } = useAppSettings();
  const router = useRouter();
  const tap = Notifications.useLastNotificationResponse();
  const openedTap = useRef<string | null>(null);

  useEffect(() => {
    configureNotificationHandler();
    return watchSignedInUser(setUserId);
  }, []);

  useEffect(() => {
    if (!userId) return;
    if (!attackAlerts && !messageAlerts && !socialAlerts) {
      unregisterFromPushes(userId);
      return;
    }

    let isCurrent = true;
    let isRegistered = false;
    const register = async (ask: boolean) => {
      isRegistered = (await registerForPushes({ ask })) !== null;
    };

    // A new runner is asked after the tour, not in the middle of it.
    void whenTourIsPast('steps').then(() => {
      if (isCurrent) void register(true);
    });
    // They may be coming back from allowing notifications in the phone's settings.
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active' && !isRegistered) register(false);
    });
    return () => {
      isCurrent = false;
      appState.remove();
    };
  }, [userId, attackAlerts, messageAlerts, socialAlerts]);

  useEffect(() => {
    if (!userId || !tap || tap.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const { identifier, content } = tap.notification.request;
    const target = pushTarget(content.data);
    if (!target || openedTap.current === identifier) return;

    openedTap.current = identifier;
    // Remembered by the phone otherwise, and opened again on the next start.
    Notifications.clearLastNotificationResponseAsync().catch(() => {});
    if (!isOpenChat(content.data)) openPushTarget(router, target);
  }, [tap, userId, router]);

  return children;
}
