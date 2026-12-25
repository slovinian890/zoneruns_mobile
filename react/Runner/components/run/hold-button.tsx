import { useEffect, useRef } from 'react';
import { Alert, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius } from '@/constants/theme';
import * as Haptics from '@/services/haptics';

const HOLD_MS = 900;

interface HoldButtonProps {
  /** Two short lines at most. */
  label: string;
  onHold: () => void;
  /** The question for screen readers, where a button can't be held. */
  question: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Only works when it's held down, so a wet sleeve can't end a run. It fills up while a finger is on it. */
export function HoldButton({ label, onHold, question, disabled, style }: HoldButtonProps) {
  const progress = useSharedValue(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const letGo = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    cancelAnimation(progress);
    progress.set(withTiming(0, { duration: 160 }));
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const press = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    progress.set(withTiming(1, { duration: HOLD_MS, easing: Easing.linear }));
    timer.current = setTimeout(() => {
      timer.current = null;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onHold();
    }, HOLD_MS);
  };

  const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: progress.get() }] }));

  return (
    <Pressable
      onPressIn={press}
      onPressOut={letGo}
      disabled={disabled}
      style={[styles.button, disabled && styles.disabled, style]}
      accessibilityRole="button"
      accessibilityLabel={label.replace('\n', ' ')}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={() =>
        Alert.alert(question, undefined, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Yes', onPress: onHold },
        ])
      }>
      <Animated.View style={[styles.fill, fillStyle]} />
      <View pointerEvents="none">
        <ThemedText type="bodyBold" style={styles.label}>{label}</ThemedText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 64,
    borderRadius: BorderRadius.full,
    overflow: 'hidden',
    backgroundColor: '#3B2224',
  },
  disabled: { opacity: 0.5 },
  fill: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, transformOrigin: 'left', backgroundColor: '#8E3B3C' },
  label: { fontSize: 14, lineHeight: 18, textAlign: 'center', color: AuroraColors.danger },
});
