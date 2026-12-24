import { describeActivity, type RunnerActivity } from '../runnerActivityService';

jest.mock('../supabase', () => ({ supabase: {} }));

const TODAY = '2026-12-24';
const nothing: RunnerActivity = { ranOn: null, ranKm: null, tookOn: null, tookTiles: null, groupName: null };
const describe_ = (activity: Partial<RunnerActivity>) => describeActivity({ ...nothing, ...activity }, TODAY);

it('tells the latest run or the latest tiles, whichever came last', () => {
  expect(describe_({ ranOn: '2026-12-24', ranKm: 6.42 })).toBe('Ran 6.4 km today');
  expect(describe_({ ranOn: '2026-12-21', ranKm: 5, tookOn: '2026-12-23', tookTiles: 1 })).toBe('Took 1 tile yesterday');
  expect(describe_({ ranOn: '2026-12-23', ranKm: 5, tookOn: '2026-12-21', tookTiles: 9 })).toBe('Ran 5 km yesterday');
});

it('names the day', () => {
  expect(describe_({ ranOn: '2026-12-21', ranKm: 5 })).toBe('Ran 5 km on Monday');
  expect(describe_({ ranOn: '2026-12-14', ranKm: 5 })).toBe('Ran 5 km on Dec 14');
});

it('falls back to the group when the news is old, and to nothing', () => {
  expect(describe_({ ranOn: '2026-11-01', ranKm: 5, groupName: 'Night Owls' })).toBe('In Night Owls');
  expect(describe_({})).toBeNull();
  expect(describeActivity(undefined, TODAY)).toBeNull();
});
