import { StyleSheet, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp, ReduceMotion } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Shadows, Spacing } from '@/constants/theme';
import { formatTimeLeft, TILE_DAYS, type TileClock } from '@/services/tileClocks';

interface ClockCardProps {
  myClocks: TileClock[];
  isPremium: boolean;
  onGetMoreDays: () => void;
}

/** Says what the days on the tiles mean, while the clock is on. */
export function ClockCard({ myClocks, isPremium, onGetMoreDays }: ClockCardProps) {
  const soonest = myClocks.reduce((least, [, , hours]) => Math.min(least, hours), Infinity);
  return (
    <Animated.View
      style={styles.card}
      entering={FadeInUp.duration(160).reduceMotion(ReduceMotion.System)}
      exiting={FadeOutUp.duration(120).reduceMotion(ReduceMotion.System)}>
      <ThemedText type="bodyBold">
        {myClocks.length === 0 ? 'You have no tiles yet' : `Your first tile loses a level in ${formatTimeLeft(soonest)}`}
      </ThemedText>
      <View style={styles.texts}>
        <ThemedText type="caption" variant="secondary">
          Run over a tile and it keeps its level for {isPremium ? TILE_DAYS.premium : TILE_DAYS.free} days. After that it loses one every day, and a run gives one back.
        </ThemedText>
        {!isPremium && (
          <Pressable onPress={onGetMoreDays} hitSlop={12} accessibilityRole="button">
            <ThemedText type="caption" style={styles.link}>Get {TILE_DAYS.premium} days with Premium</ThemedText>
          </Pressable>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    ...Shadows.floating,
    gap: 2,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.md - 4,
    borderRadius: BorderRadius.large,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.chrome,
  },
  texts: { gap: Spacing.sm - 2 },
  link: { fontWeight: '600', textDecorationLine: 'underline' },
});
