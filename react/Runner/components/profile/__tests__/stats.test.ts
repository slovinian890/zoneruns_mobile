import type { HeatTile, MonthReview, PersonalBests } from '@/services/profileCardService';
import { getLastWeeks, type RunSummary } from '@/services/runProgress';

import { getGoalFraction } from '../goal-ring';
import { compareWithMonthBefore, formatTime, getMonthPages } from '../month-review-pages';
import { getPersonalBestRows } from '../personal-bests';
import { getHeatOpacity, getHomeTiles, HEAT_STEPS } from '../run-heat-map';
import { describeDaysLeft } from '../stats-tab';
import { getDayLabel } from '../streak-week';
import { getBarHeight, getMonthLabels, getWeekLabel } from '../weeks-chart';

jest.mock('react-native-webview', () => ({ WebView: 'WebView' }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null, getAchievementIconName: (icon: string) => icon }));

const TODAY = '2026-12-23';

const run = (run_date: string, distance_km: number): RunSummary => ({
  id: `${run_date}-${distance_km}`,
  title: null,
  run_date,
  run_time: null,
  distance_km,
  duration: null,
});

describe('getGoalFraction', () => {
  it('is empty without a goal and never more than full', () => {
    expect(getGoalFraction(12, 0)).toBe(0);
    expect(getGoalFraction(5, 20)).toBe(0.25);
    expect(getGoalFraction(30, 20)).toBe(1);
  });
});

describe('weekly goal and streak labels', () => {
  it('counts the days left', () => {
    expect(describeDaysLeft(TODAY)).toBe('5 days left this week');
    expect(describeDaysLeft('2026-12-27')).toBe('Last day of the week');
  });

  it('says the state of a day in words', () => {
    expect(getDayLabel({ date: TODAY, label: 'Today', state: 'open' })).toBe('Wed, Dec 23, no run yet');
  });
});

describe('getPersonalBestRows', () => {
  const none: PersonalBests = { longest_run: null, best_pace: null, most_tiles: null, longest_streak: 0 };

  it('leaves out records without a value', () => {
    expect(getPersonalBestRows(none)).toEqual([]);
    expect(getPersonalBestRows({ ...none, longest_streak: 1 })).toEqual([{ label: 'Longest streak', value: '1 day' }]);
  });

  it('writes every record with its unit', () => {
    const rows = getPersonalBestRows({
      longest_run: { run_id: 'a', km: 14.2, date: TODAY },
      best_pace: { run_id: 'b', seconds_per_km: 292, date: TODAY },
      most_tiles: { run_id: 'c', tiles: 38, date: TODAY },
      longest_streak: 12,
    });
    expect(rows.map((row) => row.value)).toEqual(['14.2 km', '4:52 /km', '12 days', '38']);
    expect(rows.map((row) => row.runId)).toEqual(['a', 'b', undefined, 'c']);
  });
});

describe('weeks chart', () => {
  it('gives an empty week a stub, and a short one more than that', () => {
    expect(getBarHeight(0, 0)).toBe(2);
    expect(getBarHeight(0.1, 50)).toBeGreaterThan(2);
    expect(getBarHeight(25, 50)).toBe(getBarHeight(50, 50) / 2);
  });

  it('names a month once, under its first bar', () => {
    // The bars start on Oct 5, and November's first Monday is the 2nd.
    expect(getMonthLabels(getLastWeeks([], TODAY))).toEqual([
      'Oct', null, null, null, 'Nov', null, null, null, null, 'Dec', null, null,
    ]);
  });

  it('skips the first month when the next bar already starts another one', () => {
    // The bars start on Oct 26.
    expect(getMonthLabels(getLastWeeks([], '2027-01-13')).slice(0, 2)).toEqual([null, 'Nov']);
  });

  it('describes a bar', () => {
    const weeks = getLastWeeks([run('2026-12-08', 5), run('2026-12-10', 7.4), run(TODAY, 3)], TODAY);
    expect(getWeekLabel(weeks[9], TODAY)).toBe('Dec 7 to 13, 12.4 km, 2 runs');
    expect(getWeekLabel(weeks[11], TODAY)).toBe('This week, 3 km, 1 run');
  });
});

describe('run heat', () => {
  it('gets more opaque in steps', () => {
    const [once, few, often, most] = HEAT_STEPS.map((step) => step.opacity);
    expect([1, 2, 3, 4, 7, 8, 50].map(getHeatOpacity)).toEqual([once, few, few, often, often, most, most]);
  });

  it('opens on the area with the most runs, not on a holiday', () => {
    const home: HeatTile[] = [[100, 100, 6], [101, 100, 4], [102, 99, 1]];
    const holiday: HeatTile[] = [[9000, -4000, 2], [9001, -4000, 1]];
    expect(getHomeTiles([...holiday, ...home])).toEqual(home);
    expect(getHomeTiles([])).toEqual([]);
  });

  it('keeps a neighbourhood together on both sides of zero', () => {
    const tiles: HeatTile[] = [[-1, 0, 1], [0, 0, 1], [1, -1, 1]];
    expect(getHomeTiles(tiles)).toEqual(tiles);
  });
});

describe('month in review', () => {
  const quiet: MonthReview = {
    month: '2026-01-01', runs: 0, km: 0, seconds: 0, active_days: 0, km_before: 20,
    best_run: null, new_tiles: 0, rival: null, heroes: [], badges: [],
  };

  it('has one page for a month without runs', () => {
    expect(getMonthPages(quiet)).toEqual(['no-runs']);
  });

  it('skips pages without data', () => {
    expect(getMonthPages({ ...quiet, runs: 2, km: 8 })).toEqual(['numbers']);
    expect(
      getMonthPages({
        ...quiet,
        runs: 2,
        best_run: { run_id: 'a', title: null, date: '2026-01-04', km: 5, seconds: 1500 },
        new_tiles: 3,
        badges: [{ id: 'b', title: 'First run', icon: 'x', category: 'runs', requirement_value: 1 }],
      }),
    ).toEqual(['numbers', 'best-run', 'territory', 'unlocks']);
  });

  it('compares with the month before, also over New Year', () => {
    expect(compareWithMonthBefore({ ...quiet, km: 32.4 })).toBe('12.4 km more than in December');
    expect(compareWithMonthBefore({ ...quiet, km: 15 })).toBe('5 km less than in December');
    expect(compareWithMonthBefore({ ...quiet, km: 20.01 })).toBe('The same as in December');
    expect(compareWithMonthBefore({ ...quiet, km: 5, km_before: 0 })).toBe("You didn't run in December");
  });

  it('writes a duration', () => {
    expect(formatTime(18720)).toBe('5 h 12 min');
    expect(formatTime(3599)).toBe('1 h 0 min');
    expect(formatTime(1500)).toBe('25 min');
  });
});
