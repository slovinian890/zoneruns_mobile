import { StyleSheet, View } from 'react-native';

import { GoalRing } from '@/components/profile/goal-ring';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { AuroraColors, Spacing } from '@/constants/theme';
import type { MyWeek } from '@/services/myProgress';
import { describeGoal, describeStreak, formatKm } from '@/services/runProgress';

interface WeekCardProps {
  week: MyWeek;
  /** Sets or changes the weekly goal. */
  onPress: () => void;
}

/** This week in one look: how far to the goal, and the streak. */
export function WeekCard({ week: { km, goalKm, streak }, onPress }: WeekCardProps) {
  const hasGoal = goalKm > 0;
  return (
    <GlassCard onPress={onPress} accessibilityHint={hasGoal ? 'Changes your weekly goal' : 'Sets a weekly goal'}>
      <View style={styles.row}>
        <GoalRing km={km} goalKm={goalKm} size={64} strokeWidth={7} />
        <View style={styles.text}>
          <ThemedText type="bodyBold">{describeGoal(km, goalKm)}</ThemedText>
          <ThemedText type="bodySmall" variant="secondary">
            {hasGoal ? `of ${formatKm(goalKm)} km this week` : 'and see here how close you are'}
          </ThemedText>
          {streak.days > 0 && (
            <View style={styles.streak}>
              <IconSymbol name="flame.fill" size={14} color={AuroraColors.accentAmber} />
              <ThemedText type="bodySmall" style={styles.streakText}>{describeStreak(streak)}</ThemedText>
            </View>
          )}
        </View>
        <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  text: { flex: 1, gap: 2 },
  streak: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  streakText: { flexShrink: 1, color: AuroraColors.accentAmber, fontWeight: '600' },
});
