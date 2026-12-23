import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { BadgeIcon } from '@/components/badge-icon';
import { EarnedBadges } from '@/components/profile/earned-badges';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { getAchievementIconName, IconSymbol } from '@/components/ui/icon-symbol';
import { MeltItem } from '@/components/ui/melt-scroll';
import { AuroraColors, Spacing } from '@/constants/theme';
import type { ProfileCard } from '@/services/profileCardService';
import type { RunnerTitle } from '@/services/profileLookService';
import { getAchievementProgress, getAllAchievements } from '@/services/statsService';
import type { Achievement, UserStats } from '@/services/supabase';

interface BadgesTabProps {
  card: Pick<ProfileCard, 'badges' | 'title'>;
  stats: UserStats | null;
  titles: RunnerTitle[];
  onOpenTitles: () => void;
  onOpenAll: () => void;
}

interface NextBadge {
  achievement: Achievement;
  current: number;
  target: number;
  percentage: number;
}

const SHOWN_NEXT = 3;

/** The badges the runner is closest to, at most one of each kind (or it would be 100, 200 and 300 runs). */
async function findNextBadges(earnedIds: Set<string>, stats: UserStats): Promise<NextBadge[]> {
  const { achievements = [] } = await getAllAchievements();
  const started = await Promise.all(
    achievements
      .filter((achievement) => !earnedIds.has(achievement.id))
      .map(async (achievement) => ({ achievement, ...(await getAchievementProgress(achievement, stats)) })),
  );
  // A badge that's already reached but not handed out yet isn't something to work towards.
  const closest = started
    .filter(({ percentage }) => percentage > 0 && percentage < 100)
    .sort((a, b) => b.percentage - a.percentage);
  const kinds = closest.map(({ achievement }) => achievement.requirement_type);
  return closest.filter((_, i) => kinds.indexOf(kinds[i]) === i).slice(0, SHOWN_NEXT);
}

/** The cards of the Badges tab. Each melts on its own, so they belong straight in a MeltSection. */
export function BadgesTab({ card, stats, titles, onOpenTitles, onOpenAll }: BadgesTabProps) {
  const [next, setNext] = useState<NextBadge[]>([]);
  const earnedTitles = titles.filter((title) => title.earned).length;

  useEffect(() => {
    if (!stats) return;
    let isCurrent = true;
    findNextBadges(new Set(card.badges.map((badge) => badge.id)), stats).then((found) => {
      if (isCurrent) setNext(found);
    });
    return () => {
      isCurrent = false;
    };
  }, [card.badges, stats]);

  return (
    <>
      <MeltItem>
        <GlassCard onPress={onOpenTitles}>
          <View style={styles.row}>
            <View style={styles.text}>
              <ThemedText type="bodyBold">Titles</ThemedText>
              <ThemedText type="bodySmall" variant="secondary">
                {titles.length > 0 ? `${earnedTitles} of ${titles.length} earned` : 'A short name next to your bio'}
              </ThemedText>
            </View>
            {card.title && (
              <ThemedText type="bodySmall" numberOfLines={1} style={[styles.worn, { color: card.title.color }]}>
                {card.title.name}
              </ThemedText>
            )}
            <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
          </View>
        </GlassCard>
      </MeltItem>

      {card.badges.length > 0 && (
        <MeltItem>
          <EarnedBadges badges={card.badges} />
        </MeltItem>
      )}

      {next.length > 0 && (
        <MeltItem>
          <GlassCard>
            <ThemedText type="bodyBold" accessibilityRole="header" style={styles.heading}>Up next</ThemedText>
            {next.map(({ achievement, current, target, percentage }) => (
              <View
                key={achievement.id}
                style={[styles.row, styles.next]}
                accessible
                accessibilityLabel={`${achievement.title}. ${achievement.description}. ${Math.floor(current)} of ${target}`}>
                <BadgeIcon icon={getAchievementIconName(achievement.icon)} locked progress={percentage / 100} size={52} />
                <View style={styles.text}>
                  <ThemedText type="body">{achievement.title}</ThemedText>
                  <ThemedText type="bodySmall" variant="secondary">{achievement.description}</ThemedText>
                </View>
                <ThemedText type="bodySmall" variant="secondary" style={styles.progress}>
                  {Math.floor(current)} of {target}
                </ThemedText>
              </View>
            ))}
          </GlassCard>
        </MeltItem>
      )}

      <MeltItem>
        <GlassCard padding={0}>
          <Pressable
            onPress={onOpenAll}
            accessibilityRole="button"
            style={({ pressed }) => [styles.row, styles.link, pressed && styles.pressed]}>
            <ThemedText type="body" style={styles.text}>See all badges</ThemedText>
            <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
          </Pressable>
        </GlassCard>
      </MeltItem>
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 4,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  worn: {
    flexShrink: 1,
    fontWeight: '600',
  },
  heading: {
    marginBottom: Spacing.sm,
  },
  next: {
    paddingVertical: Spacing.xs,
  },
  progress: {
    fontVariant: ['tabular-nums'],
  },
  link: {
    minHeight: 48,
    paddingHorizontal: Spacing.md,
  },
  pressed: {
    opacity: 0.6,
  },
});
