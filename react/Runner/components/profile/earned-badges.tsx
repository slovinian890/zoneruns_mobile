import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BadgeIcon, tierForRunnerRank } from '@/components/badge-icon';
import { PillButton } from '@/components/profile/pill-button';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { getAchievementIconName } from '@/components/ui/icon-symbol';
import { Spacing } from '@/constants/theme';
import type { ProfileCard } from '@/services/profileCardService';

interface EarnedBadgesProps {
  badges: ProfileCard['badges'];
}

const SHOWN_AT_FIRST = 8;
const BADGE_SIZE = 56;
const RANK_CATEGORY = 'Runner Rank';

/** The badges a runner has earned, newest first. Nothing at all when there are none. */
export function EarnedBadges({ badges }: EarnedBadgesProps) {
  const [showsAll, setShowsAll] = useState(false);
  if (badges.length === 0) return null;
  const shown = showsAll ? badges : badges.slice(0, SHOWN_AT_FIRST);

  return (
    <GlassCard>
      <ThemedText type="bodyBold" accessibilityRole="header" style={styles.title}>
        Badges
      </ThemedText>
      <View style={styles.grid}>
        {shown.map((badge) => (
          <View key={badge.id} style={styles.badge} accessible accessibilityLabel={`${badge.title} badge`}>
            <BadgeIcon
              icon={getAchievementIconName(badge.icon)}
              tier={badge.category === RANK_CATEGORY ? tierForRunnerRank(badge.requirement_value) : 'default'}
              size={BADGE_SIZE}
            />
            <ThemedText type="caption" numberOfLines={2} style={styles.badgeTitle}>
              {badge.title}
            </ThemedText>
          </View>
        ))}
      </View>
      {badges.length > SHOWN_AT_FIRST && (
        <View style={styles.toggle}>
          <PillButton label={showsAll ? 'Show less' : 'Show all'} onPress={() => setShowsAll(!showsAll)} />
        </View>
      )}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  title: {
    marginBottom: Spacing.sm,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: Spacing.sm,
  },
  badge: {
    width: '25%',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: 2,
  },
  badgeTitle: {
    textAlign: 'center',
  },
  toggle: {
    alignItems: 'center',
    marginTop: Spacing.md,
  },
});
