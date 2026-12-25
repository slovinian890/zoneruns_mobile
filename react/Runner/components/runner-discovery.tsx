/**
 * The Social tab's people cards — see services/runnerDiscoveryService.ts for
 * who ends up in them.
 */
import { ScrollView, StyleSheet, View } from 'react-native';

import { RunnerAvatar, RunnerName } from '@/components/runner-look';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { TouchableOpacity } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { formatTimeAgo } from '@/services/formatTimeAgo';
import type { TileBoardEntry } from '@/services/leaderboardService';
import type { RunnerSummary, SuggestedRunner } from '@/services/runnerDiscoveryService';
import { formatTileChange, formatTiles } from '@/services/tiles';

const nameOf = (runner: RunnerSummary) => runner.display_name || runner.username;

interface SuggestedRunnersCardProps {
  runners: SuggestedRunner[];
  followedIds: Set<string>;
  onPressRunner: (userId: string) => void;
  onFollow: (userId: string) => void;
}

export function SuggestedRunnersCard({ runners, followedIds, onPressRunner, onFollow }: SuggestedRunnersCardProps) {
  return (
    <GlassCard style={styles.card} padding={0}>
      <ThemedText type="h3" style={styles.carouselTitle}>Runners to follow</ThemedText>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.carousel}>
        {runners.map((runner) => {
          const followed = followedIds.has(runner.id);
          return (
            <TouchableOpacity key={runner.id} style={styles.tile} activeOpacity={0.8} onPress={() => onPressRunner(runner.id)}>
              <RunnerAvatar userId={runner.id} uri={runner.avatar_url} size={56} />
              <RunnerName userId={runner.id} type="bodyBold" containerStyle={styles.tileName}>{nameOf(runner)}</RunnerName>
              <ThemedText type="caption" variant="muted" numberOfLines={1}>Ran {formatTimeAgo(runner.lastRunAt)}</ThemedText>
              <TouchableOpacity
                style={[styles.followButton, followed && styles.followButtonDone]}
                onPress={() => onFollow(runner.id)}
                disabled={followed}
                hitSlop={6}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ disabled: followed }}
                accessibilityLabel={followed ? `Following ${nameOf(runner)}` : `Follow ${nameOf(runner)}`}>
                <ThemedText
                  type="bodySmall"
                  lightColor={followed ? AuroraColors.textMuted : AuroraColors.onPrimary}
                  darkColor={followed ? AuroraColors.textMuted : AuroraColors.onPrimary}>
                  {followed ? 'Following' : 'Follow'}
                </ThemedText>
              </TouchableOpacity>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </GlassCard>
  );
}

interface TopRunnersCardProps {
  runners: TileBoardEntry[];
  myId: string | null;
  period: 'week' | 'all-time';
  onPressRunner: (userId: string) => void;
  onSeeAll: () => void;
}

export function TopRunnersCard({ runners, myId, period, onPressRunner, onSeeAll }: TopRunnersCardProps) {
  return (
    <GlassCard>
      <View style={styles.titleRow}>
        <ThemedText type="bodyBold" style={styles.title} accessibilityRole="header">
          {period === 'week' ? 'This week' : 'Most tiles'}
        </ThemedText>
        <TouchableOpacity onPress={onSeeAll} hitSlop={12} accessibilityRole="button" accessibilityLabel="See all ranks">
          <ThemedText type="bodySmall" variant="secondary">See all</ThemedText>
        </TouchableOpacity>
      </View>
      {runners.map((runner) => (
        <TouchableOpacity
          key={runner.id}
          style={styles.topRow}
          activeOpacity={0.7}
          onPress={() => onPressRunner(runner.id)}
          accessibilityRole="button">
          <ThemedText type="body" variant="secondary" style={styles.place}>{runner.rank}</ThemedText>
          <RunnerAvatar userId={runner.id} uri={runner.avatarUrl} size={32} />
          <RunnerName userId={runner.id} type="body" containerStyle={styles.title}>
            {runner.id === myId ? 'You' : runner.name}
          </RunnerName>
          <ThemedText type="bodyBold" style={styles.tiles}>
            {period === 'week' ? formatTileChange(runner.tiles) : formatTiles(runner.tiles)}
          </ThemedText>
        </TouchableOpacity>
      ))}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: Spacing.md },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  title: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 46 },
  place: { minWidth: 16, fontVariant: ['tabular-nums'] },
  tiles: { fontVariant: ['tabular-nums'] },
  carouselTitle: { paddingHorizontal: Spacing.md, paddingTop: Spacing.md },
  carousel: { padding: Spacing.md, gap: Spacing.sm },
  tile: {
    width: 140,
    alignItems: 'center',
    padding: Spacing.sm,
    borderRadius: BorderRadius.card,
    backgroundColor: AuroraColors.surfaceSolid,
  },
  tileName: { marginTop: Spacing.sm },
  followButton: {
    alignSelf: 'stretch',
    alignItems: 'center',
    marginTop: Spacing.sm,
    paddingVertical: 7,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: AuroraColors.primary,
    backgroundColor: AuroraColors.primary,
  },
  followButtonDone: {
    borderColor: AuroraColors.border,
    backgroundColor: 'transparent',
  },
});
