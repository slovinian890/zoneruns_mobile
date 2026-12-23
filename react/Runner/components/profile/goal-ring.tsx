import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { AuroraColors } from '@/constants/theme';
import { formatKm } from '@/services/runProgress';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const FILL_TIMING = { duration: 400, easing: Easing.bezier(0.23, 1, 0.32, 1) };
const MIN_LABEL_SIZE = 9;

interface GoalRingProps {
  km: number;
  /** 0 when no goal is set. */
  goalKm: number;
  size: number;
  strokeWidth: number;
}

/** How much of the ring is filled, from 0 to 1. */
export function getGoalFraction(km: number, goalKm: number): number {
  if (goalKm <= 0) return 0;
  return Math.min(1, Math.max(0, km / goalKm));
}

export function GoalRing({ km, goalKm, size, strokeWidth }: GoalRingProps) {
  const reducedMotion = useReducedMotion();
  const fraction = getGoalFraction(km, goalKm);
  const progress = useSharedValue(fraction);
  const shownFraction = useRef(fraction);

  useEffect(() => {
    if (shownFraction.current === fraction) return;
    shownFraction.current = fraction;
    progress.set(reducedMotion ? fraction : withTiming(fraction, FILL_TIMING));
  }, [fraction, progress, reducedMotion]);

  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const fillProps = useAnimatedProps(() => ({
    strokeDashoffset: circumference * (1 - progress.get()),
    // A rounded end draws a dot even at zero length.
    strokeOpacity: progress.get() > 0 ? 1 : 0,
  }));

  const hasGoal = goalKm > 0;
  const numberSize = size * 0.24;
  const labelSize = Math.max(MIN_LABEL_SIZE, size * 0.1);
  const circle = { cx: size / 2, cy: size / 2, r: radius, stroke: AuroraColors.zoneMine, strokeWidth, fill: 'none' };

  return (
    <View
      style={{ width: size, height: size }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        hasGoal ? `${formatKm(km)} of ${formatKm(goalKm)} kilometres this week` : `${formatKm(km)} kilometres this week`
      }>
      {/* A stroke starts at 3 o'clock, so a quarter turn back puts it at 12. */}
      <Svg width={size} height={size} style={styles.fromTop}>
        <Circle {...circle} strokeOpacity={0.18} />
        <AnimatedCircle {...circle} strokeLinecap="round" strokeDasharray={circumference} animatedProps={fillProps} />
      </Svg>

      <View style={[StyleSheet.absoluteFill, styles.center, { paddingHorizontal: strokeWidth + size * 0.06 }]}>
        {/* The ring doesn't grow with the text size setting, so its text can't either. The label above says it all. */}
        <ThemedText
          allowFontScaling={false}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[styles.number, { fontSize: numberSize, lineHeight: numberSize * 1.15 }]}>
          {formatKm(km)}
        </ThemedText>
        <ThemedText
          variant="secondary"
          allowFontScaling={false}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={{ fontSize: labelSize, lineHeight: labelSize * 1.25 }}>
          {hasGoal ? `of ${formatKm(goalKm)} km` : 'km'}
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fromTop: { transform: [{ rotate: '-90deg' }] },
  center: { alignItems: 'center', justifyContent: 'center' },
  number: { fontWeight: '700', fontVariant: ['tabular-nums'] },
});
