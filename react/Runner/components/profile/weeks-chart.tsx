import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { listRowDividerStyle } from '@/components/ui/list-row';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, Spacing } from '@/constants/theme';
import * as Haptics from '@/services/haptics';
import {
  describeDay,
  describeWeek,
  formatKm,
  getLastWeeks,
  nameRun,
  shortMonth,
  type RunSummary,
  type TrainingWeek,
} from '@/services/runProgress';

const CHART_HEIGHT = 120;
const STUB_HEIGHT = 2;
/** Keeps a very short week taller than an empty one. */
const MIN_BAR_HEIGHT = 6;

export function getBarHeight(km: number, longestKm: number): number {
  if (km <= 0) return STUB_HEIGHT;
  return Math.max(MIN_BAR_HEIGHT, (km / longestKm) * CHART_HEIGHT);
}

/** The month name for the first bar of each month, null for the other bars. */
export function getMonthLabels(weeks: TrainingWeek[]): (string | null)[] {
  const months = weeks.map((week) => shortMonth(week.start));
  return months.map((month, i) => {
    if (i > 0) return month === months[i - 1] ? null : month;
    // The chart can begin with a month's last week, and then two names would run into each other.
    return month === months[1] ? month : null;
  });
}

/** "Dec 7 to 13, 12.4 km, 3 runs" */
export function getWeekLabel(week: TrainingWeek, today: string): string {
  const count = week.runs.length;
  return `${describeWeek(week.start, today)}, ${formatKm(week.km)} km, ${count} ${count === 1 ? 'run' : 'runs'}`;
}

const newestFirst = (a: RunSummary, b: RunSummary): number =>
  `${b.run_date} ${b.run_time ?? ''}`.localeCompare(`${a.run_date} ${a.run_time ?? ''}`);

interface WeeksChartProps {
  runs: RunSummary[];
  /** YYYY-MM-DD */
  today: string;
  onOpenRun: (runId: string) => void;
}

/** The "Last 12 weeks" card: a bar per week, and the runs of the tapped one. */
export function WeeksChart({ runs, today, onOpenRun }: WeeksChartProps) {
  const weeks = useMemo(() => getLastWeeks(runs, today), [runs, today]);
  const monthLabels = useMemo(() => getMonthLabels(weeks), [weeks]);
  const [pickedStart, setPickedStart] = useState<string | null>(null);

  // A new week pushes the oldest bar out, and the picked one could be it.
  const selected = weeks.find((week) => week.start === pickedStart) ?? weeks[weeks.length - 1];
  const longestKm = Math.max(...weeks.map((week) => week.km));
  const selectedRuns = [...selected.runs].sort(newestFirst);

  const pick = (start: string) => {
    Haptics.selectionAsync();
    setPickedStart(start);
  };

  return (
    <GlassCard>
      <ThemedText type="bodyBold" accessibilityRole="header">
        Last 12 weeks
      </ThemedText>
      <ThemedText type="bodySmall" variant="secondary">
        Kilometres per week. Tap a bar to see its runs.
      </ThemedText>

      <View style={styles.bars}>
        {weeks.map((week) => {
          const isSelected = week === selected;
          return (
            <Pressable
              key={week.start}
              onPress={() => pick(week.start)}
              style={styles.column}
              accessibilityRole="button"
              accessibilityLabel={getWeekLabel(week, today)}
              accessibilityState={{ selected: isSelected }}>
              <View
                style={[styles.bar, { height: getBarHeight(week.km, longestKm) }, isSelected && styles.barSelected]}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={styles.months} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {/* Keeps the row as tall as its text at any text size. */}
        <ThemedText type="caption"> </ThemedText>
        {monthLabels.map((month, i) => {
          if (!month) return null;
          const isLast = i === weeks.length - 1;
          return (
            <ThemedText
              key={weeks[i].start}
              type="caption"
              variant="secondary"
              style={[styles.month, isLast ? styles.monthAtEnd : { left: `${(i / weeks.length) * 100}%` }]}>
              {month}
            </ThemedText>
          );
        })}
      </View>

      <View style={styles.weekRow}>
        <ThemedText type="bodyBold" style={styles.grow}>
          {describeWeek(selected.start, today)}
        </ThemedText>
        <ThemedText type="bodyBold" style={styles.km}>{`${formatKm(selected.km)} km`}</ThemedText>
      </View>
      {selectedRuns.length === 0 && (
        <ThemedText type="bodySmall" variant="secondary">
          No runs this week.
        </ThemedText>
      )}
      {selectedRuns.map((run) => {
        const title = nameRun(run.title, run.run_date);
        const km = `${formatKm(Number(run.distance_km || 0))} km`;
        return (
          <View key={run.id}>
            <View style={listRowDividerStyle} />
            <Pressable
              onPress={() => onOpenRun(run.id)}
              accessibilityRole="button"
              accessibilityLabel={`${title}, ${describeDay(run.run_date)}, ${km}`}
              accessibilityHint="Opens the run"
              style={({ pressed }) => [styles.run, pressed && styles.runPressed]}>
              <View style={styles.grow}>
                <ThemedText type="bodySmall" numberOfLines={1}>
                  {title}
                </ThemedText>
                <ThemedText type="caption" variant="secondary">
                  {describeDay(run.run_date)}
                </ThemedText>
              </View>
              <ThemedText type="bodySmall" style={styles.km}>
                {km}
              </ThemedText>
            </Pressable>
          </View>
        );
      })}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', height: CHART_HEIGHT, marginTop: Spacing.md },
  // The padding is inside the touch area, so there are no dead gaps between the bars.
  column: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 3 },
  bar: {
    width: '100%',
    maxWidth: 24,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    backgroundColor: AuroraColors.accentForest,
  },
  barSelected: { backgroundColor: AuroraColors.zoneMine },
  months: { marginTop: Spacing.xs },
  month: { position: 'absolute', top: 0, paddingLeft: 3 },
  monthAtEnd: { right: 0 },
  weekRow: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm, marginTop: Spacing.md, marginBottom: Spacing.xs },
  grow: { flex: 1 },
  km: { fontVariant: ['tabular-nums'] },
  run: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 52, paddingVertical: Spacing.xs },
  runPressed: { opacity: 0.6 },
});
