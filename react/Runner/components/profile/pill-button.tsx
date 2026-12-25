import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';

interface PillButtonProps {
  label: string;
  onPress: () => void;
  /** 'light' is the one main action on the screen. */
  tone?: 'light' | 'glass';
  /** Shows a spinner and takes no presses. */
  busy?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
}

/** The small rounded button in profile rows and in the header of a drag-down sheet. */
export function PillButton({ label, onPress, tone = 'glass', busy = false, disabled = false, accessibilityLabel = label }: PillButtonProps) {
  const [pressed, setPressed] = useState(false);
  const textColor = tone === 'light' ? AuroraColors.onPrimary : AuroraColors.text;
  const isOff = busy || disabled;

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      disabled={isOff}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled: isOff, busy }}>
      <Animated.View
        style={[
          styles.pill,
          tone === 'light' ? styles.light : styles.glass,
          disabled && styles.disabled,
          {
            transform: [{ scale: pressed ? 0.96 : 1 }],
            transitionProperty: 'transform',
            transitionDuration: '120ms',
            transitionTimingFunction: 'ease-out',
          },
        ]}>
        {/* Stays in place under the spinner, so the button keeps its width. */}
        <ThemedText type="bodySmall" style={[styles.label, { color: textColor }, busy && styles.hidden]}>
          {label}
        </ThemedText>
        {busy && (
          <View style={styles.spinner}>
            <ActivityIndicator size="small" color={textColor} />
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: 36,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  light: {
    backgroundColor: AuroraColors.primary,
  },
  glass: {
    backgroundColor: AuroraColors.surfaceStrong,
  },
  disabled: {
    opacity: 0.4,
  },
  label: {
    fontWeight: '600',
  },
  hidden: {
    opacity: 0,
  },
  spinner: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
