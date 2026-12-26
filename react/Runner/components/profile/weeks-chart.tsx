import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';

import { formatDuration } from '@/components/run/run-row';
import {
  compareWithWeekBefore,
  formatTick,
  formatValue,
  getAverage,
  getAxis,
  getHeight,
  getRunPart,
  getTotals,
  getValue,
  type Axis,
  type WeekMetric,
} from '@/components/profile/weeks-chart-data';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { listRowDividerStyle } from '@/components/ui/list-row';
import { Pressable } from '@/components/ui/pressable';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { AuroraColors, Spacing } from '@/constants/theme';
import * as Haptics from '@/services/haptics';
import {
  describeDay,
  describeWeek,
  formatKm,
  formatPace,
  getLastWeeks,
  nameRun,
  shortMonth,
  type RunSummary,
  type TrainingWeek,
} from '@/services/runProgress';

const CHART_HEIGHT = 140;
/** For the numbers of the scale. */
const SCALE_WIDTH = 36;
const STUB_HEIGHT = 2;
/** Keeps a very short week taller than an empty one. */
const MIN_BAR_HEIGHT = 6;
const SHOWN_RUNS = 3;

const METRICS: { key: WeekMetric; label: string; hint: string }[] = [
  { key: 'distance', label: 'Distance', hint: 'Kilometres per week. Each block is a run.' },
  { key: 'time', label: 'Time', hint: 'Running time per week. Each block is a run.' },
  { key: 'pace', label: 'Pace', hint: 'Average pace per week. Higher is faster.' },
];

/** The month name for the first bar of each month, null for the other bars. */
export function getMonthLabels(weeks: TrainingWeek[]): (string | null)[] {
  const months = weeks.map((week) => shortMonth(week.start));
  return months.map((month, i) => {
    if (i > 0) return month === months[i - 1] ? null : month;
    // The chart can begin with a month's last week, and then two names would run into each other.
    return month === months[1] ? month : null;
  });
}

const countRuns = (count: number) => `${count} ${count === 1 ? 'run' : 'runs'}`;

/** "Dec 7 to 13, 12.4 km, 1:04:10, 5:11 /km, 3 runs" */
export function getWeekLabel(week: TrainingWeek, today: string): string {
  const { km, seconds, pace } = getTotals(week.runs);
  return [
    describeWeek(week.start, today),
    formatValue(km, 'distance'),
    seconds > 0 && formatValue(seconds, 'time'),
    pace !== null && formatValue(pace, 'pace'),
    countRuns(week.runs.length),
  ]
    .filter(Boolean)
    .join(', ');
}

const oldestFirst = (a: RunSummary, b: RunSummary): number =>
  `${a.run_date} ${a.run_time ?? ''}`.localeCompare(`${b.run_date} ${b.run_time ?? ''}`);

interface WeekBarProps {
  week: TrainingWeek;
  metric: 'distance' | 'time';
  axis: Axis | null;
  isSelected: boolean;
}

/** A week as a stack of its runs, the first one at the bottom. */
function WeekBar({ week, metric, axis, isSelected }: WeekBarProps) {
  const parts = [...week.runs].sort(oldestFirst).map((run) => ({ id: run.id, size: getRunPart(run, metric) })).filter(({ size }) => size > 0);
  const color = isSelected ? styles.selected : styles.unselected;
  if (!axis || parts.length === 0) return <View style={[styles.stub, color]} />;
  const total = parts.reduce((sum, { size }) => sum + size, 0);
  const height = Math.max(MIN_BAR_HEIGHT, getHeight(total, axis) * CHART_HEIGHT);
  // A bar too low for its gaps is drawn in one piece.
  const isSplit = height > parts.length * 5;
  return (
    <View style={[styles.bar, { height }, !isSplit && color]}>
      {isSplit && parts.map(({ id, size }) => <View key={id} style={[{ flexGrow: size, flexBasis: 0 }, color]} />)}
    </View>
  );
}

interface OverlayProps {
  width: number;
  axis: Axis;
  average: number | null;
  /** The pace of each week. Empty for the other two, which have bars. */
  points: (number | null)[];
  selectedIndex: number;
}

/** What is drawn as lines: the average, and pace from week to week. */
function Overlay({ width, axis, average, points, selectedIndex }: OverlayProps) {
  const toY = (value: number) => (1 - getHeight(value, axis)) * CHART_HEIGHT;
  const dots = points.flatMap((value, i) => (value === null ? [] : [{ i, x: ((i + 0.5) / points.length) * width, y: toY(value) }]));
  return (
    // Dots at the very edge of the scale need room beyond it.
    <Svg width={width} height={CHART_HEIGHT + 12} viewBox={`0 -6 ${width} ${CHART_HEIGHT + 12}`} style={styles.overlay} pointerEvents="none">
      {average !== null && (
        <Line x1={0} x2={width} y1={toY(average)} y2={toY(average)} stroke={AuroraColors.warning} strokeWidth={1.5} strokeDasharray="4 4" />
      )}
      {dots.length > 1 && (
        <Polyline points={dots.map(({ x, y }) => `${x},${y}`).join(' ')} fill="none" stroke={AuroraColors.textMuted} strokeWidth={2} strokeLinejoin="round" />
      )}
      {dots.map(({ i, x, y }) => (
        <Circle
          key={i}
          cx={x}
          cy={y}
          r={i === selectedIndex ? 5.5 : 4}
          fill={i === selectedIndex ? AuroraColors.zoneMine : AuroraColors.text}
          stroke={AuroraColors.surfaceSolid}
          strokeWidth={2}
        />
      ))}
    </Svg>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact} accessible accessibilityLabel={`${label}: ${value}`}>
      <ThemedText type="caption" variant="secondary" numberOfLines={1}>{label}</ThemedText>
      <ThemedText type="bodyBold" style={styles.tabular} numberOfLines={1} adjustsFontSizeToFit>{value}</ThemedText>
    </View>
  );
}

interface WeeksChartProps {
  runs: RunSummary[];
  /** YYYY-MM-DD */
  today: string;
  onOpenRun: (runId: string) => void;
  /** All runs of the week that starts on this Monday. */
  onOpenWeek: (start: string) => void;
}

/** The "Last 12 weeks" card: distance, time or pace week by week, and the numbers and latest runs of the tapped week. */
export function WeeksChart({ runs, today, onOpenRun, onOpenWeek }: WeeksChartProps) {
  const weeks = useMemo(() => getLastWeeks(runs, today), [runs, today]);
  const monthLabels = useMemo(() => getMonthLabels(weeks), [weeks]);
  const [metric, setMetric] = useState<WeekMetric>('distance');
  const [pickedStart, setPickedStart] = useState<string | null>(null);
  const [plotWidth, setPlotWidth] = useState(0);

  const { values, average, axis } = useMemo(() => {
    const weekValues = weeks.map((week) => getValue(getTotals(week.runs), metric));
    return { values: weekValues, average: getAverage(weeks, metric), axis: getAxis(weekValues, metric) };
  }, [weeks, metric]);

  // A new week pushes the oldest bar out, and the picked one could be it.
  const selected = weeks.find((week) => week.start === pickedStart) ?? weeks[weeks.length - 1];
  const totals = getTotals(selected.runs);
  const comparison = compareWithWeekBefore(weeks, selected, metric, today);
  const latestRuns = [...selected.runs].sort(oldestFirst).reverse().slice(0, SHOWN_RUNS);
  const otherRuns = selected.runs.length - latestRuns.length;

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
        {METRICS.find(({ key }) => key === metric)?.hint}
      </ThemedText>
      <SegmentedControl segments={METRICS} value={metric} onChange={(key) => setMetric(key as WeekMetric)} style={styles.metrics} />

      <View style={styles.plot} onLayout={({ nativeEvent }) => setPlotWidth(nativeEvent.layout.width - SCALE_WIDTH)}>
        {axis?.ticks.map((tick) => (
          <View
            key={tick}
            style={[styles.tick, { bottom: getHeight(tick, axis) * CHART_HEIGHT }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants">
            <View style={[styles.gridLine, tick === axis.bottom && styles.baseLine]} />
            <ThemedText type="caption" variant="secondary" style={styles.tickLabel} maxFontSizeMultiplier={1.2} numberOfLines={1}>
              {formatTick(tick, metric)}
            </ThemedText>
          </View>
        ))}
        <View style={styles.bars}>
          {weeks.map((week) => {
            const isSelected = week === selected;
            return (
              <Pressable
                key={week.start}
                onPress={() => pick(week.start)}
                style={[styles.column, isSelected && styles.columnSelected]}
                accessibilityRole="button"
                accessibilityLabel={getWeekLabel(week, today)}
                accessibilityState={{ selected: isSelected }}>
                {metric !== 'pace' && <WeekBar week={week} metric={metric} axis={axis} isSelected={isSelected} />}
              </Pressable>
            );
          })}
        </View>
        {axis && plotWidth > 0 && (
          <Overlay
            width={plotWidth}
            axis={axis}
            average={average}
            points={metric === 'pace' ? values : []}
            selectedIndex={weeks.indexOf(selected)}
          />
        )}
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
      {average !== null && (
        <View style={styles.average}>
          <Svg width={20} height={2}>
            <Line x1={0} x2={20} y1={1} y2={1} stroke={AuroraColors.warning} strokeWidth={1.5} strokeDasharray="4 4" />
          </Svg>
          <ThemedText type="caption" variant="secondary" style={styles.tabular}>
            {metric === 'pace' ? `Average ${formatValue(average, metric)}` : `Average week ${formatValue(average, metric)}`}
          </ThemedText>
        </View>
      )}

      <View style={styles.weekRow}>
        <ThemedText type="bodyBold" style={styles.grow}>
          {describeWeek(selected.start, today)}
        </ThemedText>
        <ThemedText type="bodySmall" variant="secondary">
          {selected.runs.length === 0 ? 'No runs' : countRuns(selected.runs.length)}
        </ThemedText>
      </View>
      {comparison && (
        <ThemedText type="bodySmall" variant="secondary" style={styles.tabular}>
          {comparison}
        </ThemedText>
      )}
      {selected.runs.length > 0 && (
        <View style={styles.facts}>
          <Fact label="Distance" value={formatValue(totals.km, 'distance')} />
          <Fact label="Time" value={totals.seconds > 0 ? formatValue(totals.seconds, 'time') : '–'} />
          <Fact label="Pace /km" value={totals.pace === null ? '–' : formatPace(totals.pace)} />
          <Fact label="Longest" value={formatValue(totals.longestKm, 'distance')} />
        </View>
      )}
      {latestRuns.map((run) => {
        const title = nameRun(run.title, run.run_date);
        const { km, seconds, pace } = getTotals([run]);
        const details = [describeDay(run.run_date), seconds > 0 && formatDuration(seconds), pace !== null && formatValue(pace, 'pace')]
          .filter(Boolean)
          .join(' · ');
        return (
          <View key={run.id}>
            <View style={listRowDividerStyle} />
            <Pressable
              onPress={() => onOpenRun(run.id)}
              accessibilityRole="button"
              accessibilityLabel={`${title}, ${details}, ${formatKm(km)} km`}
              accessibilityHint="Opens the run"
              style={({ pressed }) => [styles.run, pressed && styles.runPressed]}>
              <View style={styles.grow}>
                <ThemedText type="bodySmall" numberOfLines={1}>
                  {title}
                </ThemedText>
                <ThemedText type="caption" variant="secondary" style={styles.tabular}>
                  {details}
                </ThemedText>
              </View>
              <ThemedText type="bodySmall" style={styles.tabular}>
                {`${formatKm(km)} km`}
              </ThemedText>
            </Pressable>
          </View>
        );
      })}
      {otherRuns > 0 && (
        <View>
          <View style={listRowDividerStyle} />
          <Pressable
            onPress={() => onOpenWeek(selected.start)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.run, styles.others, pressed && styles.runPressed]}>
            <ThemedText type="bodyBold" style={styles.grow}>
              {`Show ${otherRuns} other ${otherRuns === 1 ? 'run' : 'runs'}`}
            </ThemedText>
            <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
          </Pressable>
        </View>
      )}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  metrics: { marginTop: Spacing.sm },
  plot: { height: CHART_HEIGHT, marginTop: Spacing.md },
  tick: { position: 'absolute', left: 0, right: 0, height: 0, flexDirection: 'row', alignItems: 'center' },
  gridLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: AuroraColors.border },
  baseLine: { backgroundColor: AuroraColors.textFaint },
  tickLabel: { width: SCALE_WIDTH, textAlign: 'right', fontVariant: ['tabular-nums'] },
  bars: { flexDirection: 'row', height: CHART_HEIGHT, marginRight: SCALE_WIDTH },
  overlay: { position: 'absolute', left: 0, top: -6 },
  // The padding is inside the touch area, so there are no dead gaps between the bars.
  column: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 3 },
  columnSelected: { backgroundColor: AuroraColors.highlight, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  bar: {
    width: '100%',
    maxWidth: 24,
    // The first run stands at the bottom.
    flexDirection: 'column-reverse',
    gap: 2,
    overflow: 'hidden',
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  stub: { width: '100%', maxWidth: 24, height: STUB_HEIGHT },
  unselected: { backgroundColor: AuroraColors.accentForest },
  selected: { backgroundColor: AuroraColors.zoneMine },
  months: { marginTop: Spacing.xs, marginRight: SCALE_WIDTH },
  month: { position: 'absolute', top: 0, paddingLeft: 3 },
  monthAtEnd: { right: 0 },
  average: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: Spacing.xs },
  weekRow: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm, marginTop: Spacing.md },
  facts: { flexDirection: 'row', gap: Spacing.sm, marginVertical: Spacing.sm },
  fact: { flexGrow: 1, flexShrink: 1, gap: 1 },
  grow: { flex: 1 },
  tabular: { fontVariant: ['tabular-nums'] },
  run: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 52, paddingVertical: Spacing.xs },
  runPressed: { opacity: 0.6 },
  others: { minHeight: 48 },
});
