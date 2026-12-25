import { useEffect, useId, useSyncExternalStore } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Shadows, Spacing } from '@/constants/theme';
import { getToast, hideToast, subscribeToToasts, toastDuration, type ToastKind } from '@/services/toast';

const LOOKS: Record<ToastKind, { icon: IconSymbolName; color: string }> = {
  success: { icon: 'checkmark.circle.fill', color: AuroraColors.success },
  error: { icon: 'exclamationmark.triangle.fill', color: AuroraColors.danger },
  info: { icon: 'info.circle.fill', color: AuroraColors.textMuted },
};

// A popup is its own window and covers the app's messages, so popups bring a
// host of their own. The one opened last shows the message.
let hosts: string[] = [];
const hostListeners = new Set<() => void>();
const setHosts = (next: string[]) => {
  hosts = next;
  hostListeners.forEach((listener) => listener());
};
const subscribeToHosts = (listener: () => void) => {
  hostListeners.add(listener);
  return () => {
    hostListeners.delete(listener);
  };
};

/** So a message that moves to another host isn't read out twice. */
let lastAnnouncedId = 0;

/** Shows the messages from services/toast.ts. One sits at the root of the app, and one in every popup that can cause a message. */
export function ToastHost() {
  const id = useId();
  const insets = useSafeAreaInsets();
  const isOnTop = useSyncExternalStore(subscribeToHosts, () => hosts[hosts.length - 1] === id);
  const toast = useSyncExternalStore(subscribeToToasts, getToast);

  useEffect(() => {
    setHosts([...hosts, id]);
    return () => setHosts(hosts.filter((host) => host !== id));
  }, [id]);

  useEffect(() => {
    if (!toast || !isOnTop) return;
    if (toast.id !== lastAnnouncedId) {
      lastAnnouncedId = toast.id;
      AccessibilityInfo.announceForAccessibility([toast.title, toast.message].filter(Boolean).join('. '));
    }
    const timer = setTimeout(() => hideToast(toast.id), toastDuration(toast));
    return () => clearTimeout(timer);
  }, [toast, isOnTop]);

  if (!toast || !isOnTop) return null;
  const { icon, color } = LOOKS[toast.kind];

  return (
    <View style={[styles.area, { top: insets.top + Spacing.sm }]} pointerEvents="box-none">
      <Animated.View
        key={toast.id}
        entering={FadeInUp.duration(220).reduceMotion(ReduceMotion.System)}
        exiting={FadeOutUp.duration(160).reduceMotion(ReduceMotion.System)}>
        <Pressable
          style={[styles.toast, Shadows.floating]}
          onPress={() => hideToast(toast.id)}
          accessibilityRole="alert"
          accessibilityHint="Tap to close">
          <IconSymbol name={icon} size={20} color={color} />
          <View style={styles.texts}>
            <ThemedText type="bodyBold" style={styles.title}>{toast.title}</ThemedText>
            {!!toast.message && (
              <ThemedText type="bodySmall" variant="secondary">{toast.message}</ThemedText>
            )}
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  area: { position: 'absolute', left: Spacing.md, right: Spacing.md, alignItems: 'center', zIndex: 1000, elevation: 20 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 2,
    maxWidth: 480,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.md - 4,
    borderRadius: BorderRadius.large,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.chromeRaised,
  },
  texts: { flexShrink: 1, gap: 1 },
  title: { fontSize: 15, lineHeight: 20 },
});
