import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';

/** Breathes once every couple of seconds, so it reads as "coming" instead of "empty". */
const BREATHE = {
  animationName: { '0%': { opacity: 1 }, '50%': { opacity: 0.45 }, '100%': { opacity: 1 } },
  animationDuration: '1600ms',
  animationIterationCount: 'infinite',
  animationTimingFunction: 'ease-in-out',
} as const;

interface BoneProps {
  width?: DimensionValue;
  height?: number;
  round?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** One grey shape where something is about to appear. */
export function Bone({ width = '100%', height = 14, round, style }: BoneProps) {
  return <View style={[styles.bone, { width, height, borderRadius: round ? height / 2 : Math.min(8, height / 2) }, style]} />;
}

interface SkeletonProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Holds the bones, moves them, and tells screen readers what they mean. */
export function Skeleton({ children, style }: SkeletonProps) {
  return (
    <Animated.View
      style={[BREATHE, style]}
      accessible
      accessibilityLabel="Loading"
      accessibilityState={{ busy: true }}>
      {children}
    </Animated.View>
  );
}

interface SkeletonRowsProps {
  rows?: number;
  /** What stands at the start of a row. */
  start?: 'circle' | 'square' | 'none';
  /** A short number at the end of a row. */
  hasEnd?: boolean;
  style?: StyleProp<ViewStyle>;
}

const TEXT_WIDTHS = ['62%', '48%', '70%', '55%'] as const;

/** Rows of people, runs, messages: a picture, two lines, sometimes a number. */
export function SkeletonRows({ rows = 7, start = 'circle', hasEnd, style }: SkeletonRowsProps) {
  return (
    <Skeleton style={[styles.rows, style]}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={styles.row}>
          {start !== 'none' && <Bone width={46} height={46} round={start === 'circle'} />}
          <View style={styles.texts}>
            <Bone width={TEXT_WIDTHS[i % TEXT_WIDTHS.length]} />
            <Bone width="38%" height={11} />
          </View>
          {hasEnd && <Bone width={44} height={18} />}
        </View>
      ))}
    </Skeleton>
  );
}

/** A big card on top and rows below it. */
export function SkeletonPage({ start = 'square' }: Pick<SkeletonRowsProps, 'start'>) {
  return (
    <Skeleton style={styles.page}>
      <Bone height={128} style={styles.card} />
      <Bone width="35%" height={12} />
      {[0, 1, 2, 3].map((i) => (
        <View key={i} style={styles.row}>
          {start !== 'none' && <Bone width={46} height={46} round={start === 'circle'} />}
          <View style={styles.texts}>
            <Bone width={TEXT_WIDTHS[i]} />
            <Bone width="38%" height={11} />
          </View>
          <Bone width={44} height={18} />
        </View>
      ))}
    </Skeleton>
  );
}

/** The feed's run cards: who, the map, the big number. */
export function SkeletonPosts() {
  return (
    <Skeleton style={styles.page}>
      {[0, 1].map((i) => (
        <View key={i} style={styles.post}>
          <View style={styles.row}>
            <Bone width={40} height={40} round />
            <View style={styles.texts}>
              <Bone width="45%" />
              <Bone width="28%" height={11} />
            </View>
          </View>
          <Bone height={170} />
          <Bone width="42%" height={30} />
          <Bone width="60%" height={12} />
        </View>
      ))}
    </Skeleton>
  );
}

/** A profile: the hero, who it is, and the cards. */
export function SkeletonProfile() {
  const insets = useSafeAreaInsets();
  return (
    <Skeleton style={[styles.page, { paddingTop: insets.top + Spacing.md }]}>
      <Bone width={140} height={140} style={styles.hero} />
      <View style={styles.row}>
        <Bone width={54} height={54} round />
        <View style={styles.texts}>
          <Bone width="45%" height={18} />
          <Bone width="32%" height={11} />
        </View>
      </View>
      <Bone width="70%" />
      <Bone height={84} style={styles.card} />
      <Bone height={96} style={styles.card} />
      <Bone height={180} style={styles.card} />
    </Skeleton>
  );
}

const styles = StyleSheet.create({
  hero: { alignSelf: 'center', borderRadius: 40 },
  bone: { backgroundColor: AuroraColors.chromeRaised },
  rows: { gap: Spacing.md, padding: Spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 4 },
  texts: { flex: 1, gap: 8 },
  page: { gap: Spacing.md, padding: Spacing.md },
  card: { borderRadius: BorderRadius.large },
  post: { gap: Spacing.md, padding: Spacing.md, borderRadius: BorderRadius.large, backgroundColor: AuroraColors.bgElevated },
});
