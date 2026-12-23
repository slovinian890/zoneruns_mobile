import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { GoalRing } from '@/components/profile/goal-ring';
import { PersonalBestsList } from '@/components/profile/personal-bests';
import { PillButton } from '@/components/profile/pill-button';
import { StreakWeek } from '@/components/profile/streak-week';
import { WeeksChart } from '@/components/profile/weeks-chart';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { listRowDividerStyle } from '@/components/ui/list-row';
import { MeltItem } from '@/components/ui/melt-scroll';
import { AuroraColors, Spacing } from '@/constants/theme';
import type { PersonalBests } from '@/services/profileCardService';
import {
  describeGoal,
  describeStreak,
  firstDayOfLastMonth,
  getDaysLeftInWeek,
  getStreak,
  getWeekDays,
  getWeekKm,
  monthName,
  type RunSummary,
} from '@/services/runProgress';

interface StatsTabProps {
  runs: RunSummary[];
  /** YYYY-MM-DD */
  today: string;
  /** 0 when no goal is set. */
  weeklyGoalKm: number;
  bests: PersonalBests;
  onEditGoal: () => void;
  onOpenRun: (runId: string) => void;
}

export function describeDaysLeft(today: string): string {
  const days = getDaysLeftInWeek(today);
  return days === 1 ? 'Last day of the week' : `${days} days left this week`;
}

/** The cards of the Stats tab. Each melts on its own, so they belong straight in a MeltSection. */
export function StatsTab({ runs, today, weeklyGoalKm, bests, onEditGoal, onOpenRun }: StatsTabProps) {
  const router = useRouter();
  const weekKm = useMemo(() => getWeekKm(runs, today), [runs, today]);
  const weekDays = useMemo(() => getWeekDays(runs, today), [runs, today]);
  const streak = useMemo(() => getStreak(runs, today), [runs, today]);

  return (
    <>
      <MeltItem>
        <GlassCard>
          <View style={styles.goal}>
            <GoalRing km={weekKm} goalKm={weeklyGoalKm} size={132} strokeWidth={13} />
            <View style={styles.goalText}>
              <ThemedText type="bodyBold" accessibilityRole="header">
                Weekly goal
              </ThemedText>
              <ThemedText type="bodySmall">{weeklyGoalKm > 0 ? describeGoal(weekKm, weeklyGoalKm) : 'Not set yet'}</ThemedText>
              <ThemedText type="bodySmall" variant="secondary">
                {describeDaysLeft(today)}
              </ThemedText>
              <View style={styles.goalButton}>
                <PillButton label={weeklyGoalKm > 0 ? 'Change goal' : 'Set a goal'} onPress={onEditGoal} />
              </View>
            </View>
          </View>
        </GlassCard>
      </MeltItem>

      <MeltItem>
        <GlassCard>
          <ThemedText type="bodyBold" accessibilityRole="header">
            Streak
          </ThemedText>
          <ThemedText type="bodySmall" variant="secondary" style={styles.streakText}>
            {describeStreak(streak)}
          </ThemedText>
          <StreakWeek days={weekDays} />
        </GlassCard>
      </MeltItem>

      <MeltItem>
        <PersonalBestsList bests={bests} onOpenRun={onOpenRun} />
      </MeltItem>

      <MeltItem>
        <WeeksChart runs={runs} today={today} onOpenRun={onOpenRun} />
      </MeltItem>

      <MeltItem>
        <GlassCard padding={0}>
          <LinkRow title="Where you run most" subtitle="Only you can see this" onPress={() => router.push('/run-heat')} />
          <View style={[listRowDividerStyle, styles.divider]} />
          <LinkRow
            title="Month in review"
            subtitle={monthName(firstDayOfLastMonth(today))}
            onPress={() => router.push('/month-review')}
          />
        </GlassCard>
      </MeltItem>
    </>
  );
}

function LinkRow({ title, subtitle, onPress }: { title: string; subtitle: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}
      style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}>
      <View style={styles.linkText}>
        <ThemedText type="bodyBold">{title}</ThemedText>
        <ThemedText type="bodySmall" variant="secondary">
          {subtitle}
        </ThemedText>
      </View>
      <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Wraps under the ring when large text no longer fits beside it.
  goal: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.md },
  goalText: { flex: 1, minWidth: 130, gap: 2 },
  goalButton: { alignSelf: 'flex-start', marginTop: Spacing.sm },
  streakText: { marginBottom: Spacing.md },
  link: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, minHeight: 60 },
  linkPressed: { opacity: 0.6 },
  linkText: { flex: 1, gap: 2 },
  divider: { marginHorizontal: Spacing.md },
});
