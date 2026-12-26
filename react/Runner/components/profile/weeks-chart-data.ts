/** The numbers behind the "Last 12 weeks" chart. */
import { formatDuration } from '@/components/run/run-row';
import { formatKm, formatPace, isInFirstDays, type RunSummary, type TrainingWeek } from '@/services/runProgress';
import { intervalToSeconds } from '@/services/runsService';

export type WeekMetric = 'distance' | 'time' | 'pace';

const kmOf = (run: RunSummary): number => Number(run.distance_km) || 0;
const secondsOf = (run: RunSummary): number => intervalToSeconds(run.duration);

/** What one run adds to its week's bar. */
export const getRunPart = (run: RunSummary, metric: 'distance' | 'time'): number => (metric === 'distance' ? kmOf(run) : secondsOf(run));

export interface RunTotals {
  km: number;
  seconds: number;
  /** Seconds per kilometre, over the runs that have both. Null without one. */
  pace: number | null;
  longestKm: number;
}

export function getTotals(runs: RunSummary[]): RunTotals {
  const timed = runs.filter((run) => kmOf(run) > 0 && secondsOf(run) > 0);
  const sum = (from: RunSummary[], value: (run: RunSummary) => number) => from.reduce((total, run) => total + value(run), 0);
  return {
    km: sum(runs, kmOf),
    seconds: sum(runs, secondsOf),
    pace: timed.length > 0 ? sum(timed, secondsOf) / sum(timed, kmOf) : null,
    longestKm: Math.max(0, ...runs.map(kmOf)),
  };
}

/** Null only for the pace of a week without one. */
export function getValue({ km, seconds, pace }: RunTotals, metric: WeekMetric): number | null {
  return metric === 'distance' ? km : metric === 'time' ? seconds : pace;
}

export function formatValue(value: number, metric: WeekMetric): string {
  if (metric === 'distance') return `${formatKm(value)} km`;
  return metric === 'time' ? formatDuration(Math.round(value)) : `${formatPace(value)} /km`;
}

/**
 * The usual week, from the first one with a run in it. This week isn't over yet, so it doesn't count.
 * Null before there is a whole week to go by.
 */
export function getAverage(weeks: TrainingWeek[], metric: WeekMetric): number | null {
  const first = weeks.findIndex(({ runs }) => runs.length > 0);
  const counted = first < 0 ? [] : weeks.slice(first, -1);
  if (counted.length === 0) return null;
  const { km, seconds, pace } = getTotals(counted.flatMap(({ runs }) => runs));
  if (metric === 'pace') return pace;
  return (metric === 'distance' ? km : seconds) / counted.length;
}

export interface Axis {
  /** The value at the bottom of the chart and the one at its top. For pace the top is the faster, smaller one. */
  bottom: number;
  top: number;
  ticks: number[];
}

const STEPS: Record<WeekMetric, number[]> = {
  distance: [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500],
  time: [5, 10, 15, 30, 60, 120, 180, 300, 600, 1200, 3000].map((minutes) => minutes * 60),
  pace: [5, 10, 15, 30, 60, 120, 300, 600, 1800],
};
const MAX_STEPS = 4;

/** A scale of round numbers around all the values. Null when there is nothing to show. */
export function getAxis(values: (number | null)[], metric: WeekMetric): Axis | null {
  const known = values.filter((value) => value !== null);
  const highest = Math.max(...known);
  if (known.length === 0 || highest <= 0) return null;
  const lowest = metric === 'pace' ? Math.min(...known) : 0;

  const steps = STEPS[metric];
  const countSteps = (step: number) => Math.max(1, Math.ceil(highest / step) - Math.floor(lowest / step));
  const step = steps.find((size) => countSteps(size) <= MAX_STEPS) ?? steps[steps.length - 1];
  const from = Math.floor(lowest / step);
  const ticks = Array.from({ length: countSteps(step) + 1 }, (_, i) => (from + i) * step);
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  return metric === 'pace' ? { bottom: high, top: low, ticks } : { bottom: low, top: high, ticks };
}

/** 0 at the bottom of the chart, 1 at its top. */
export const getHeight = (value: number, { bottom, top }: Axis): number => (value - bottom) / (top - bottom);

/** As short as it gets, for the edge of the chart: "15", "45m", "1.5h", "5:30" */
export function formatTick(value: number, metric: WeekMetric): string {
  if (metric === 'distance') return formatKm(value);
  if (metric === 'pace') return formatPace(value);
  if (value === 0) return '0';
  return value < 3600 ? `${value / 60}m` : `${formatKm(value / 3600)}h`;
}

/**
 * "3.2 km more than the week before". This week is held against the same days of last week.
 * Null when one of the two has nothing to compare.
 */
export function compareWithWeekBefore(weeks: TrainingWeek[], week: TrainingWeek, metric: WeekMetric, today: string): string | null {
  const index = weeks.indexOf(week);
  if (index < 1) return null;
  const isThisWeek = index === weeks.length - 1;
  const before = weeks[index - 1];
  const runsBefore = isThisWeek ? before.runs.filter((run) => isInFirstDays(run.run_date, before.start, today)) : before.runs;
  const now = getValue(getTotals(week.runs), metric);
  const then = getValue(getTotals(runsBefore), metric);
  if (now === null || then === null || (now === 0 && then === 0)) return null;

  const than = isThisWeek ? 'at this point last week' : 'the week before';
  const difference = formatValue(Math.abs(now - then), metric);
  if (difference === formatValue(0, metric)) return `The same as ${than}`;
  const [more, less] = metric === 'pace' ? ['slower', 'faster'] : ['more', 'less'];
  return `${difference} ${now > then ? more : less} than ${than}`;
}
