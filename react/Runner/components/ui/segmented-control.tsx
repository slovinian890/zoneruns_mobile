import { useEffect, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, Easing } from 'react-native-reanimated';
import * as Haptics from '@/services/haptics';

import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';

/** With more of them, equal widths would cut off the longer names on a small phone. */
const MAX_EQUAL = 5;

const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);

interface Segment {
  key: string;
  label: string;
}

interface SegmentedControlProps {
  segments: Segment[];
  value: string;
  onChange: (key: string) => void;
  style?: StyleProp<ViewStyle>;
}

/**
 * Glass pill tab switcher (Following/Followers/search, Mine/Discover/Ranks, …)
 * — a sliding chartreuse pill under the active label instead of each segment
 * flipping its own background.
 */
export function SegmentedControl({ segments, value, onChange, style }: SegmentedControlProps) {
  const [layouts, setLayouts] = useState<Record<string, { x: number; width: number }>>({});
  const x = useSharedValue(0);
  const w = useSharedValue(0);

  useEffect(() => {
    const l = layouts[value];
    if (!l) return;
    x.set(withTiming(l.x, { duration: 250, easing: EASE_IN_OUT }));
    w.set(withTiming(l.width, { duration: 250, easing: EASE_IN_OUT }));
  }, [value, layouts, x, w]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }],
    width: w.get(),
  }));

  const handleLayout = (key: string) => (e: LayoutChangeEvent) => {
    const { x: lx, width } = e.nativeEvent.layout;
    setLayouts((prev) => ({ ...prev, [key]: { x: lx, width } }));
    if (key === value && w.get() === 0) {
      x.set(lx);
      w.set(width);
    }
  };

  return (
    <View style={[styles.wrap, style]} accessibilityRole="tablist">
      <View pointerEvents="none" style={[StyleSheet.absoluteFillObject, styles.tint]} />
      {layouts[value] && <Animated.View style={[styles.pill, pillStyle]} />}
      {segments.map((seg) => {
        const active = seg.key === value;
        return (
          <Pressable
            key={seg.key}
            onLayout={handleLayout(seg.key)}
            onPress={() => {
              if (seg.key !== value) Haptics.selectionAsync();
              onChange(seg.key);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            style={[styles.segment, segments.length > MAX_EQUAL && styles.byLength]}
            hitSlop={4}>
            <ThemedText
              type="bodyBold"
              numberOfLines={1}
              style={styles.label}
              lightColor={active ? AuroraColors.onPrimary : AuroraColors.textMuted}
              darkColor={active ? AuroraColors.onPrimary : AuroraColors.textMuted}>
              {seg.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    borderRadius: BorderRadius.full,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: AuroraColors.border,
    borderTopColor: AuroraColors.highlight,
    padding: 4,
  },
  tint: {
    backgroundColor: AuroraColors.surface,
  },
  pill: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    left: 0,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.primary,
  },
  // As wide as its place: Android measures bold text too narrow, and cuts off the last word.
  label: {
    alignSelf: 'stretch',
    textAlign: 'center',
  },
  segment: {
    flex: 1,
    paddingVertical: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  byLength: { flexBasis: 'auto' },
});
