import { useState, type PropsWithChildren } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';

interface GlassCardProps extends PropsWithChildren {
  style?: StyleProp<ViewStyle>;
  /** Inner content padding. Defaults to the standard card padding (16). */
  padding?: number;
  /** Makes the whole card a press target with the house press-scale feedback. */
  onPress?: () => void;
  /** What a press does, for screen readers, when the text on the card doesn't say it. */
  accessibilityHint?: string;
  disabled?: boolean;
}

/**
 * The app's one card surface: translucent glass over the ambient background,
 * a hairline border, and a brighter 1px top edge to catch a hint of light —
 * replaces every flat `backgroundColor: colors.card` panel.
 *
 * No blur or shadow on purpose: a screen shows many cards at once, and the
 * phone would recalculate each one on every frame of a scroll. The ambient
 * background is already soft, so there's nothing sharp to blur. A card that
 * floats over other content needs a solid backgroundColor in `style` instead.
 */
export function GlassCard({ children, style, padding = Spacing.md, onPress, accessibilityHint, disabled }: GlassCardProps) {
  const [pressed, setPressed] = useState(false);

  const panel = (
    <View style={[styles.wrap, { padding }, !onPress && style]}>
      <View>{children}</View>
    </View>
  );

  if (!onPress) return panel;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      accessibilityRole="button"
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      style={style}>
      <Animated.View
        style={{
          transform: [{ scale: pressed ? 0.98 : 1 }],
          opacity: disabled ? 0.5 : 1,
          transitionProperty: 'transform',
          transitionDuration: '120ms',
          transitionTimingFunction: 'ease-out',
        }}>
        {panel}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: BorderRadius.large + 4, // 20
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: AuroraColors.border,
    borderTopColor: AuroraColors.highlight,
    backgroundColor: AuroraColors.surface,
  },
});
