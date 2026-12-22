/**
 * The Social tab's people cards — see services/runnerDiscoveryService.ts for
 * who ends up in them.
 */
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui/avatar';
import { GlassCard } from '@/components/ui/glass-card';
import { ListRow } from '@/components/ui/list-row';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { formatTimeAgo } from '@/services/formatTimeAgo';
import type { RunnerSummary, SuggestedRunner, TopRunner } from '@/services/runnerDiscoveryService';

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
              <Avatar uri={runner.avatar_url} size={56} />
              <ThemedText type="bodyBold" numberOfLines={1} style={styles.tileName}>{nameOf(runner)}</ThemedText>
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
  runners: TopRunner[];
  period: 'week' | 'all-time';
  onPressRunner: (userId: string) => void;
  onSeeAll: () => void;
}

export function TopRunnersCard({ runners, period, onPressRunner, onSeeAll }: TopRunnersCardProps) {
  return (
    <GlassCard style={styles.card}>
      <View style={styles.titleRow}>
        <ThemedText type="h3" style={styles.title}>
          {period === 'week' ? 'Top runners this week' : 'Top runners'}
        </ThemedText>
        <TouchableOpacity onPress={onSeeAll} hitSlop={12} accessibilityRole="button" accessibilityLabel="See full leaderboard">
          <ThemedText type="bodySmall" variant="secondary">See all</ThemedText>
        </TouchableOpacity>
      </View>
      {runners.map((runner) => (
        <ListRow
          key={runner.id}
          avatarUri={runner.avatar_url}
          title={`${runner.rank}. ${nameOf(runner)}`}
          subtitle={`@${runner.username}`}
          trailing={<ThemedText type="bodySmall">{runner.area}</ThemedText>}
          onPress={() => onPressRunner(runner.id)}
        />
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
