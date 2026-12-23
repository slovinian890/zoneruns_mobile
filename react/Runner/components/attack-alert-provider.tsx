/**
 * Global "under attack" banner — mounted once at the app root (inside
 * AuthGuard, so a session already exists). Shows attacks as they happen,
 * catches up on the ones missed while the app was closed, and registers the
 * phone for pushes (see services/notificationsService.ts's header comment).
 */
import { useCallback, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { AppState, StyleSheet, View, Pressable } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from '@/services/haptics';

import { GlassCard } from '@/components/ui/glass-card';
import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { useAppSettings } from '@/hooks/use-app-settings';
import { supabase, AttackNotification } from '@/services/supabase';
import {
  configureNotificationHandler,
  registerForAttackPushNotifications,
  unregisterAttackPushNotifications,
  subscribeToAttackNotifications,
  unsubscribeFromAttackNotifications,
  addAttackNotificationResponseListener,
  formatMissedAttacks,
  getUnreadAttackNotifications,
  markAttackNotificationsRead,
} from '@/services/notificationsService';

const AUTO_DISMISS_MS = 6000;

interface AttackAlert {
  id: string;
  message: string;
}

export function AttackAlertProvider({ children }: PropsWithChildren) {
  const [queue, setQueue] = useState<AttackAlert[]>([]);
  // An attack can arrive both live and as an unread row.
  const shownIds = useRef(new Set<string>());
  const [userId, setUserId] = useState<string | null>(null);
  const { attackAlerts } = useAppSettings();
  const router = useRouter();

  const showAttacks = useCallback((rows: AttackNotification[]) => {
    // Not on screen: leave them unread, they show when the app is opened again.
    if (AppState.currentState !== 'active') return;
    const fresh = rows.filter((row) => !shownIds.current.has(row.id));
    if (fresh.length === 0) return;

    const ids = fresh.map((row) => row.id);
    ids.forEach((id) => shownIds.current.add(id));
    markAttackNotificationsRead(ids);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
    setQueue((q) => [...q, { id: ids[0], message: formatMissedAttacks(fresh) }]);
  }, []);

  const goToCompete = useCallback(() => {
    router.push('/(tabs)');
  }, [router]);

  useEffect(() => {
    configureNotificationHandler();

    // Repeated events for the same user (INITIAL_SESSION, TOKEN_REFRESHED)
    // set the same id, so the subscription below isn't rebuilt for them.
    supabase.auth.getSession().then(({ data }) => setUserId(data.session?.user?.id ?? null));

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user?.id ?? null);
    });

    const tapSub = addAttackNotificationResponseListener(goToCompete);

    return () => {
      tapSub.remove();
      authListener.subscription.unsubscribe();
    };
  }, [goToCompete]);

  // Both delivery paths follow the "Attack alerts" switch in Settings.
  useEffect(() => {
    if (!userId) return;
    if (!attackAlerts) {
      unregisterAttackPushNotifications(userId);
      return;
    }

    let isCurrent = true;
    const catchUp = () =>
      getUnreadAttackNotifications(userId).then((rows) => {
        if (isCurrent) showAttacks(rows);
      });

    let isRegistered = false;
    const register = async (ask: boolean) => {
      isRegistered = (await registerForAttackPushNotifications({ ask })) !== null;
    };

    register(true);
    catchUp();
    const channel = subscribeToAttackNotifications(userId, (row) => showAttacks([row]));
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      catchUp();
      // They may be coming back from allowing notifications in the phone's settings.
      if (!isRegistered) register(false);
    });

    return () => {
      isCurrent = false;
      appStateSub.remove();
      unsubscribeFromAttackNotifications(channel);
      // The next account must not see alerts meant for this one.
      setQueue([]);
    };
  }, [userId, attackAlerts, showAttacks]);

  const dismissTop = useCallback(() => {
    setQueue((q) => q.slice(1));
  }, []);

  const current = queue[0];

  return (
    <>
      {children}
      {current && (
        <AttackBanner
          key={current.id}
          message={current.message}
          onDismiss={dismissTop}
          onPress={() => {
            dismissTop();
            goToCompete();
          }}
        />
      )}
    </>
  );
}

function AttackBanner({
  message,
  onDismiss,
  onPress,
}: {
  message: string;
  onDismiss: () => void;
  onPress: () => void;
}) {
  const insets = useSafeAreaInsets();
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withTiming(1, { duration: 260, easing: Easing.out(Easing.cubic) });

    const timer = setTimeout(() => {
      progress.value = withTiming(0, { duration: 220, easing: Easing.in(Easing.cubic) }, (finished) => {
        if (finished) runOnJS(onDismiss)();
      });
    }, AUTO_DISMISS_MS);

    return () => clearTimeout(timer);
    // Intentionally once per mount (banner is re-keyed per notification id by the parent).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * -24 }],
  }));

  return (
    <Animated.View pointerEvents="box-none" style={[styles.wrap, { top: insets.top + Spacing.sm }, animatedStyle]}>
      <GlassCard onPress={onPress} padding={Spacing.sm + 2} style={styles.backing}>
        <View style={styles.row}>
          <View style={styles.iconBadge}>
            <IconSymbol name="exclamationmark.triangle.fill" size={18} color={AuroraColors.danger} />
          </View>
          <View style={styles.textCol}>
            <ThemedText type="bodyBold" style={{ color: AuroraColors.danger }}>
              Under attack!
            </ThemedText>
            <ThemedText type="bodySmall" variant="secondary">
              {message}
            </ThemedText>
          </View>
          <Pressable onPress={onDismiss} hitSlop={10}>
            <IconSymbol name="xmark" size={16} color={AuroraColors.textMuted} />
          </Pressable>
        </View>
      </GlassCard>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    zIndex: 999,
    elevation: 10,
  },
  // Solid: it lands on top of page titles, and Android has no real blur to hide them.
  backing: {
    backgroundColor: AuroraColors.surfaceSolid,
    borderRadius: BorderRadius.large + 4, // GlassCard's own
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  iconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(217, 96, 59, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
});
