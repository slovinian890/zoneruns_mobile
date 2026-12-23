import { StyleSheet, View } from 'react-native';

import { GoalRing } from '@/components/profile/goal-ring';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { Spacing } from '@/constants/theme';
import { describeGoal, describeStreak, type Streak } from '@/services/runProgress';

interface WeekCardProps {
  km: number;
  goalKm: number;
  streak: Streak;
  /** Sets or changes the weekly goal. */
  onPress: () => void;
}

/** This week in one look: the goal, the streak, and what to do next. */
export function WeekCard({ km, goalKm, streak, onPress }: WeekCardProps) {
  return (
    <GlassCard onPress={onPress} accessibilityHint={goalKm > 0 ? 'Changes your weekly goal' : 'Sets a weekly goal'}>
      <View style={styles.row}>
        <GoalRing km={km} goalKm={goalKm} size={80} strokeWidth={8} />
        <View style={styles.text}>
          <ThemedText type="bodyBold" style={styles.goal}>{describeGoal(km, goalKm)}</ThemedText>
          <ThemedText type="bodySmall" variant="secondary">{describeStreak(streak)}</ThemedText>
        </View>
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  goal: {
    lineHeight: 21,
  },
});
