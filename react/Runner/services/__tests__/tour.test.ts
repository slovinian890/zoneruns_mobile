import AsyncStorage from '@react-native-async-storage/async-storage';

let mockRuns: { count: number | null; error: object | null } | Promise<never>;
jest.mock('../supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: async () => mockRuns }) }) },
}));

type Tour = typeof import('../tour');
let tour: Tour;

beforeEach(async () => {
  await AsyncStorage.clear();
  mockRuns = { count: 0, error: null };
  jest.isolateModules(() => {
    tour = jest.requireActual<Tour>('../tour');
  });
});

it('opens for an account that has never run', async () => {
  await tour.checkTourFor('new');
  expect(tour.getTourPhase()).toBe('intro');
});

it('stays away from someone who already runs', async () => {
  mockRuns = { count: 3, error: null };
  await tour.checkTourFor('old');
  expect(tour.getTourPhase()).toBe('over');
});

it('comes only once per account', async () => {
  await tour.checkTourFor('a');
  tour.endTour();
  await tour.checkTourFor(null);
  await tour.checkTourFor('a');
  expect(tour.getTourPhase()).toBe('over');
  await tour.checkTourFor('b');
  expect(tour.getTourPhase()).toBe('intro');
});

it('comes on a later start when the check failed', async () => {
  mockRuns = { count: null, error: {} };
  await tour.checkTourFor('new');
  expect(tour.getTourPhase()).toBe('over');
  mockRuns = { count: 0, error: null };
  await tour.checkTourFor(null);
  await tour.checkTourFor('new');
  expect(tour.getTourPhase()).toBe('intro');
});

it('does not hold up the app on bad internet', async () => {
  jest.useFakeTimers();
  mockRuns = new Promise<never>(() => {});
  const check = tour.checkTourFor('new');
  await jest.advanceTimersByTimeAsync(5000);
  await check;
  expect(tour.getTourPhase()).toBe('over');
  jest.useRealTimers();
});

it('does not start again when the session is refreshed', async () => {
  await tour.checkTourFor('new');
  tour.showTourSteps();
  await tour.checkTourFor('new');
  expect(tour.getTourPhase()).toBe('steps');
});

it('lets the location question through after the intro and the notifications after the tour', async () => {
  const asked: string[] = [];
  void tour.whenTourIsPast('intro').then(() => asked.push('location'));
  void tour.whenTourIsPast('steps').then(() => asked.push('notifications'));
  await tour.checkTourFor('new');
  expect(asked).toEqual([]);
  tour.showTourSteps();
  await Promise.resolve();
  expect(asked).toEqual(['location']);
  tour.endTour();
  await Promise.resolve();
  expect(asked).toEqual(['location', 'notifications']);
});
