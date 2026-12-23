import {
  describeGoal,
  describeStreak,
  describeWeek,
  firstDayOfLastMonth,
  formatKm,
  formatPace,
  getDaysLeftInWeek,
  getLastWeeks,
  getStreak,
  getWeekDays,
  getWeekKm,
  monthName,
  nameRun,
  type RunSummary,
} from '../runProgress';

const run = (run_date: string, distance_km = 5): RunSummary => ({
  id: `${run_date}-${distance_km}`,
  title: null,
  run_date,
  run_time: null,
  distance_km,
  duration: '0:30:00',
});

// 2026-12-23 is a Wednesday, so its week runs from Monday the 21st to Sunday the 27th.
const TODAY = '2026-12-23';

describe('getWeekKm', () => {
  it('counts Monday to Sunday and nothing before', () => {
    expect(getWeekKm([run('2026-12-20', 9), run('2026-12-21', 4), run('2026-12-23', 3.5)], TODAY)).toBe(7.5);
  });

  it('puts Sunday in the week that ends with it', () => {
    expect(getWeekKm([run('2026-12-21', 4), run('2026-12-27', 6)], '2026-12-27')).toBe(10);
  });

  it('adds up distances the API sends as text', () => {
    expect(getWeekKm([{ ...run(TODAY), distance_km: '4.50' as unknown as number }], TODAY)).toBe(4.5);
  });

  it('reaches the goal when the decimals add up to it', () => {
    const km = getWeekKm([run('2026-12-21', 2.3), run('2026-12-22', 6.1), run('2026-12-23', 6.6)], TODAY);
    expect(km).toBe(15);
    expect(describeGoal(km, 15)).toBe('Weekly goal reached');
  });
});

describe('getStreak', () => {
  it('counts today and the days before it', () => {
    expect(getStreak([run('2026-12-21'), run('2026-12-22'), run('2026-12-23')], TODAY)).toEqual({ days: 3, ranToday: true });
  });

  it('stays alive until the end of today', () => {
    expect(getStreak([run('2026-12-21'), run('2026-12-22')], TODAY)).toEqual({ days: 2, ranToday: false });
  });

  it('ends after a whole day without a run', () => {
    expect(getStreak([run('2026-12-20'), run('2026-12-21')], TODAY)).toEqual({ days: 0, ranToday: false });
  });

  it('counts two runs on one day once', () => {
    expect(getStreak([run('2026-12-23', 3), run('2026-12-23', 5)], TODAY).days).toBe(1);
  });

  it('carries on over the night the clocks change', () => {
    const days = ['2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26'].map((date) => run(date));
    expect(getStreak(days, '2026-10-26').days).toBe(4);
  });

  it('carries on over New Year', () => {
    expect(getStreak([run('2026-12-31'), run('2027-01-01')], '2027-01-01').days).toBe(2);
  });
});

describe('getWeekDays', () => {
  it('says what happened on each day', () => {
    const week = getWeekDays([run('2026-12-21')], TODAY);
    expect(week.map((day) => day.state)).toEqual(['ran', 'missed', 'open', 'ahead', 'ahead', 'ahead', 'ahead']);
    expect(week.map((day) => day.label)).toEqual(['Mon', 'Tue', 'Today', 'Thu', 'Fri', 'Sat', 'Sun']);
  });

  it('marks today as done after a run', () => {
    expect(getWeekDays([run(TODAY)], TODAY)[2]).toEqual({ date: TODAY, label: 'Today', state: 'ran' });
  });
});

describe('getLastWeeks', () => {
  it('gives twelve weeks, oldest first, with empty ones in between', () => {
    const weeks = getLastWeeks([run('2026-12-22', 6), run('2026-12-07', 4), run('2026-12-09', 2)], TODAY);
    expect(weeks).toHaveLength(12);
    expect(weeks[11]).toMatchObject({ start: '2026-12-21', km: 6 });
    expect(weeks[10]).toMatchObject({ start: '2026-12-14', km: 0, runs: [] });
    expect(weeks[9]).toMatchObject({ start: '2026-12-07', km: 6 });
    expect(weeks[9].runs).toHaveLength(2);
  });

  it('leaves out older runs', () => {
    expect(getLastWeeks([run('2026-01-01', 50)], TODAY).every((week) => week.km === 0)).toBe(true);
  });
});

describe('texts', () => {
  it('says how far the goal is', () => {
    expect(describeGoal(18, 25)).toBe('7 km to your weekly goal');
    expect(describeGoal(18.64, 25)).toBe('6.4 km to your weekly goal');
    expect(describeGoal(24.99, 25)).toBe('0.1 km to your weekly goal');
    expect(describeGoal(25, 25)).toBe('Weekly goal reached');
    expect(describeGoal(3, 0)).toBe('Set a weekly goal');
  });

  it('says what the streak needs', () => {
    expect(describeStreak({ days: 5, ranToday: false })).toBe('5-day streak. Run today to keep it.');
    expect(describeStreak({ days: 1, ranToday: true })).toBe('1-day streak. Today is done.');
    expect(describeStreak({ days: 0, ranToday: false })).toBe('Run today to start a streak.');
  });

  it('names a week', () => {
    expect(describeWeek('2026-12-21', TODAY)).toBe('This week');
    expect(describeWeek('2026-12-14', TODAY)).toBe('Last week');
    expect(describeWeek('2026-12-07', TODAY)).toBe('Dec 7 to 13');
    expect(describeWeek('2026-11-30', TODAY)).toBe('Nov 30 to Dec 6');
  });

  it('names a run without saying its day twice', () => {
    expect(nameRun('Morning loop', TODAY)).toBe('Morning loop');
    expect(nameRun('Run – Wed, Dec 23', TODAY)).toBe('Run');
    expect(nameRun('Run – Tue, Dec 22', TODAY)).toBe('Run – Tue, Dec 22');
    expect(nameRun(null, TODAY)).toBe('Run');
  });

  it('shortens kilometres', () => {
    expect([formatKm(7), formatKm(6.44), formatKm(24.96), formatKm(0)]).toEqual(['7', '6.4', '25', '0']);
  });

  it('writes a pace', () => {
    expect([formatPace(292), formatPace(300), formatPace(359.6)]).toEqual(['4:52', '5:00', '6:00']);
  });

  it('counts the days left with today', () => {
    expect(getDaysLeftInWeek(TODAY)).toBe(5);
    expect(getDaysLeftInWeek('2026-12-27')).toBe(1);
  });

  it('finds last month, also in January', () => {
    expect(firstDayOfLastMonth(TODAY)).toBe('2026-11-01');
    expect(firstDayOfLastMonth('2027-01-04')).toBe('2026-12-01');
    expect(monthName('2026-11-01')).toBe('November');
  });
});
