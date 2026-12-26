import { ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp, ReduceMotion } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui/avatar';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Shadows, Spacing } from '@/constants/theme';
import type { LiveRun } from '@/services/liveTiles';
import { formatTiles } from '@/services/tiles';

interface LiveCardProps {
  /** Null until the first answer. */
  runs: LiveRun[] | null;
  hasFailed: boolean;
  onFind: (userId: string) => void;
}

function describe(runs: LiveRun[] | null, hasFailed: boolean): { title: string; text: string } {
  if (hasFailed) return { title: 'Live runs didn’t load', text: 'Check your internet. This tries again by itself.' };
  if (!runs) return { title: 'Looking for runners…', text: 'Everyone who shares their run shows up here.' };
  if (runs.length === 0) {
    return { title: 'Nobody is running live right now', text: 'Leave this on and they show up as soon as someone starts.' };
  }
  return { title: `${runs.length} running now`, text: 'Tap a runner to find them on the map.' };
}

/** Lists who is running, while their tiles fill in on the map. */
export function LiveCard({ runs, hasFailed, onFind }: LiveCardProps) {
  const { title, text } = describe(runs, hasFailed);
  return (
    <Animated.View
      style={styles.card}
      entering={FadeInUp.duration(160).reduceMotion(ReduceMotion.System)}
      exiting={FadeOutUp.duration(120).reduceMotion(ReduceMotion.System)}>
      <View style={styles.texts}>
        <ThemedText type="bodyBold">{title}</ThemedText>
        <ThemedText type="caption" variant="secondary">{text}</ThemedText>
      </View>
      {!!runs?.length && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.runners}>
          {runs.map(({ userId, name, avatarUrl, tiles }) => (
            <Pressable
              key={userId}
              onPress={() => onFind(userId)}
              style={({ pressed }) => [styles.runner, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`${name}, ${formatTiles(tiles.length)}. Show on the map`}>
              <Avatar uri={avatarUrl} size={30} />
              <View style={styles.name}>
                <ThemedText type="bodySmall" style={styles.bold} numberOfLines={1}>{name}</ThemedText>
                <ThemedText type="caption" variant="secondary">{formatTiles(tiles.length)}</ThemedText>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    ...Shadows.floating,
    gap: Spacing.sm,
    paddingVertical: Spacing.sm + 2,
    borderRadius: BorderRadius.large,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.chrome,
  },
  texts: { gap: 2, paddingHorizontal: Spacing.md - 4 },
  runners: { gap: Spacing.sm, paddingHorizontal: Spacing.md - 4 },
  runner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 44,
    paddingLeft: 7,
    paddingRight: Spacing.md - 4,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.surfaceStrong,
  },
  pressed: { opacity: 0.6 },
  name: { maxWidth: 130 },
  bold: { fontWeight: '600' },
});
