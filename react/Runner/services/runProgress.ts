/**
 * The runner's week, streak and last twelve weeks, worked out from their runs.
 * Weeks start on Monday, and every day is a local calendar day (YYYY-MM-DD),
 * the same as `run_date` in the database.
 */

/** The part of a run that Profile needs. The full row also holds the route, which can be megabytes. */
export interface RunSummary {
  id: string;
  title: string | null;
  run_date: string;
  run_time: string | null;
  distance_km: number;
  duration: string | null;
  /** One row when the run was competitive. */
  territory_claims?: { id: string }[];
}

export interface Streak {
  days: number;
  ranToday: boolean;
}

export interface TrainingWeek {
  /** The week's Monday. */
  start: string;
  km: number;
  runs: RunSummary[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

// Counted in whole UTC days, so the night the clocks change is never 23 or 25 hours long.
const toDayNumber = (date: string): number => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const toDate = (dayNumber: number): string => new Date(dayNumber * DAY_MS).toISOString().slice(0, 10);

/** 0 for Monday to 6 for Sunday. Day 0 was a Thursday. */
const weekdayOf = (dayNumber: number): number => (dayNumber + 3) % 7;
const mondayOf = (dayNumber: number): number => dayNumber - weekdayOf(dayNumber);

/** Rounded to 10 m: adding decimals leaves 14.999999999999998 where a 15 km goal has been reached. */
const sumKm = (runs: RunSummary[]): number =>
  Math.round(runs.reduce((km, run) => km + Number(run.distance_km || 0), 0) * 100) / 100;

/** Runs from the most recent weeks, oldest week first. Weeks without a run are there too. */
export function getLastWeeks(runs: RunSummary[], today: string, count = 12): TrainingWeek[] {
  const thisMonday = mondayOf(toDayNumber(today));
  return Array.from({ length: count }, (_, i) => {
    const monday = thisMonday - (count - 1 - i) * 7;
    const weekRuns = runs.filter((run) => mondayOf(toDayNumber(run.run_date)) === monday);
    return { start: toDate(monday), km: sumKm(weekRuns), runs: weekRuns };
  });
}

/** The runs of the week that starts on this Monday. */
export function getWeekRuns(runs: RunSummary[], start: string): RunSummary[] {
  const monday = toDayNumber(start);
  return runs.filter((run) => mondayOf(toDayNumber(run.run_date)) === monday);
}

/** Whether a day of the week that starts on `start` comes no later in its week than today does in this one. */
export function isInFirstDays(date: string, start: string, today: string): boolean {
  return toDayNumber(date) - toDayNumber(start) <= weekdayOf(toDayNumber(today));
}

export function getWeekKm(runs: RunSummary[], today: string): number {
  return getLastWeeks(runs, today, 1)[0].km;
}

/** Days run in a row. Without a run today the streak is still alive, as long as there was one yesterday. */
export function getStreak(runs: RunSummary[], today: string): Streak {
  const runDays = new Set(runs.map((run) => toDayNumber(run.run_date)));
  const todayNumber = toDayNumber(today);
  const ranToday = runDays.has(todayNumber);

  let days = 0;
  for (let day = ranToday ? todayNumber : todayNumber - 1; runDays.has(day); day--) days++;
  return { days, ranToday };
}

/** One decimal at most, and none when it's zero: 7, 6.4, 25. */
export function formatKm(km: number): string {
  return String(Number(km.toFixed(1)));
}

/** Seconds per kilometre as "4:52" */
export function formatPace(secondsPerKm: number): string {
  const seconds = Math.round(secondsPerKm);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** "7 km to your goal" */
export function describeGoal(km: number, goalKm: number): string {
  if (goalKm <= 0) return 'Set a weekly goal';
  const left = goalKm - km;
  // Rounding must never say "0 km to your goal" while it isn't reached.
  return left <= 0 ? 'Weekly goal reached' : `${formatKm(Math.max(0.1, left))} km to your goal`;
}

/** "5 days in a row", "5 days in a row. Run today to keep it." For a streak of at least a day. */
export function describeStreak({ days, ranToday }: Streak): string {
  const streak = `${days} ${days === 1 ? 'day' : 'days'} in a row`;
  return ranToday ? streak : `${streak}. Run today to keep it.`;
}

const formatDay = (dayNumber: number, options: Intl.DateTimeFormatOptions): string =>
  new Date(dayNumber * DAY_MS).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });

/** "This week", "Last week" or "Dec 1 to 7" */
export function describeWeek(start: string, today: string): string {
  const monday = toDayNumber(start);
  const weeksAgo = (mondayOf(toDayNumber(today)) - monday) / 7;
  if (weeksAgo === 0) return 'This week';
  if (weeksAgo === 1) return 'Last week';

  const sunday = monday + 6;
  const sameMonth = start.slice(0, 7) === toDate(sunday).slice(0, 7);
  const last = formatDay(sunday, sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' });
  return `${formatDay(monday, { month: 'short', day: 'numeric' })} to ${last}`;
}

/** "Mon, Dec 21" */
export function describeDay(date: string): string {
  return formatDay(toDayNumber(date), { weekday: 'short', month: 'short', day: 'numeric' });
}

/** "Today, 18:05", "Yesterday, 7:40" or "Mon, Dec 21, 18:05". `time` is HH:MM, with or without seconds. */
export function describeWhen(date: string, time: string | null | undefined, today: string): string {
  const daysAgo = toDayNumber(today) - toDayNumber(date);
  const day = daysAgo === 0 ? 'Today' : daysAgo === 1 ? 'Yesterday' : describeDay(date);
  return [day, time?.slice(0, 5).replace(/^0/, '')].filter(Boolean).join(', ');
}

export interface RunWeek {
  /** "This week", "Last week" or "Dec 1 to 7" */
  title: string;
  /** Newest first. */
  data: RunSummary[];
}

/** Weeks that have a run in them, the latest first. */
export function groupByWeek(runs: RunSummary[], today: string): RunWeek[] {
  const weeks: RunWeek[] = [];
  let monday = NaN;
  for (const run of runs) {
    const runMonday = mondayOf(toDayNumber(run.run_date));
    if (runMonday !== monday) {
      monday = runMonday;
      weeks.push({ title: describeWeek(toDate(monday), today), data: [] });
    }
    weeks[weeks.length - 1].data.push(run);
  }
  return weeks;
}

export interface MonthSoFar {
  km: number;
  runs: RunSummary[];
  /** Up to the same day of the month before. */
  lastMonthKm: number;
}

export function getMonthSoFar(runs: RunSummary[], today: string): MonthSoFar {
  const lastMonth = firstDayOfLastMonth(today).slice(0, 7);
  const day = today.slice(8);
  const thisMonthRuns = runs.filter((run) => run.run_date.slice(0, 7) === today.slice(0, 7));
  const lastMonthRuns = runs.filter((run) => run.run_date.slice(0, 7) === lastMonth && run.run_date.slice(8) <= day);
  return { km: sumKm(thisMonthRuns), runs: thisMonthRuns, lastMonthKm: sumKm(lastMonthRuns) };
}

/** "12 km more than at this point in November" */
export function compareWithLastMonth({ km, lastMonthKm }: MonthSoFar, today: string): string {
  const month = monthName(firstDayOfLastMonth(today));
  const difference = Number((km - lastMonthKm).toFixed(1));
  if (difference === 0) return `Just as much as at this point in ${month}`;
  return `${formatKm(Math.abs(difference))} km ${difference > 0 ? 'more' : 'less'} than at this point in ${month}`;
}

/** What to call a run. One without a name of its own is saved as "Run – Mon, Dec 21", which would say the day twice next to its date. */
export function nameRun(title: string | null, date: string): string {
  return !title || title === `Run – ${describeDay(date)}` ? 'Run' : title;
}

/** "Dec" */
export function shortMonth(date: string): string {
  return formatDay(toDayNumber(date), { month: 'short' });
}

/** "November" */
export function monthName(date: string): string {
  return formatDay(toDayNumber(date), { month: 'long' });
}

/** The first day of the month before `today`'s. */
export function firstDayOfLastMonth(today: string): string {
  const [year, month] = today.split('-').map(Number);
  return month === 1 ? `${year - 1}-12-01` : `${year}-${String(month - 1).padStart(2, '0')}-01`;
}
