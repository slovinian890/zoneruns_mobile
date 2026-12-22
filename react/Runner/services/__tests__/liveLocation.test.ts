import * as Location from 'expo-location';
import { AppState } from 'react-native';
import { watchLiveLocation } from '../liveLocation';

jest.mock('expo-location', () => ({
  Accuracy: { BestForNavigation: 6 },
  watchPositionAsync: jest.fn(),
}));

type Watch = {
  options: Location.LocationOptions;
  emit: (fix: Location.LocationObject) => void;
  fail: (reason: string) => void;
  remove: jest.Mock;
};

const watches: Watch[] = [];
const someFix = { coords: { latitude: 46, longitude: 14, accuracy: 5 }, timestamp: 1 } as Location.LocationObject;

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  AppState.currentState = 'active';
  watches.length = 0;
  (Location.watchPositionAsync as jest.Mock).mockImplementation(async (options, emit, fail) => {
    const remove = jest.fn();
    watches.push({ options, emit, fail, remove });
    return { remove };
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('asks for a fix every second, with no minimum distance', async () => {
  const watch = watchLiveLocation(jest.fn());
  await jest.advanceTimersByTimeAsync(0);
  expect(watches[0].options.timeInterval).toBe(1000);
  expect(watches[0].options.distanceInterval).toBeUndefined();
  watch.remove();
});

it('starts again after iOS ends the watch with an error', async () => {
  const onFix = jest.fn();
  const watch = watchLiveLocation(onFix);
  await jest.advanceTimersByTimeAsync(0);

  watches[0].fail('Location unknown');
  await jest.advanceTimersByTimeAsync(2_500);

  expect(watches).toHaveLength(2);
  expect(watches[0].remove).toHaveBeenCalled();
  watches[1].emit(someFix);
  expect(onFix).toHaveBeenCalledWith(someFix);
  watch.remove();
});

it('starts again when fixes silently stop, but not while they keep coming', async () => {
  const watch = watchLiveLocation(jest.fn());
  await jest.advanceTimersByTimeAsync(0);

  for (let s = 0; s < 40; s++) {
    watches[0].emit(someFix);
    await jest.advanceTimersByTimeAsync(1_000);
  }
  expect(watches).toHaveLength(1);

  await jest.advanceTimersByTimeAsync(18_000);
  expect(watches).toHaveLength(2);
  watch.remove();
});

it('stops for good once removed', async () => {
  const onFix = jest.fn();
  const watch = watchLiveLocation(onFix);
  await jest.advanceTimersByTimeAsync(0);
  watch.remove();

  await jest.advanceTimersByTimeAsync(60_000);
  watches[0].emit(someFix);
  expect(watches).toHaveLength(1);
  expect(watches[0].remove).toHaveBeenCalled();
  expect(onFix).not.toHaveBeenCalled();
});
