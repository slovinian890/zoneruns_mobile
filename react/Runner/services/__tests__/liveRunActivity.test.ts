/** Drives the lock-screen card the way a run does: once a second, on a made-up iPhone. */
import { readFileSync } from 'fs';
import { join } from 'path';

import type { RunCardState } from '../liveRunActivity';

const mockNative = { start: jest.fn(), update: jest.fn(), end: jest.fn(), addListener: jest.fn() };
let mockHasModule = true;
jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => (mockHasModule ? mockNative : null) }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let card: typeof import('../liveRunActivity');
const loadApp = () => jest.isolateModules(() => { card = jest.requireActual('../liveRunActivity'); });

const state = (more: Partial<RunCardState> = {}): RunCardState => ({
  startedAtMs: 0, elapsedSeconds: 0, distance: '0.00', pace: '0:00', tiles: 0,
  hint: 'Run a loop', isLoopClosed: false, isPaused: false, ...more,
});
const seconds = (count: number) => jest.advanceTimersByTimeAsync(count * 1000);

beforeEach(() => {
  jest.useFakeTimers();
  Object.values(mockNative).forEach((fn) => fn.mockReset());
  [mockNative.start, mockNative.update, mockNative.end].forEach((fn) => fn.mockResolvedValue(undefined));
  mockHasModule = true;
  loadApp();
});
afterEach(() => jest.useRealTimers());

test('goes up once, then only sends news every 5 seconds', async () => {
  for (let second = 0; second < 20; second++) {
    card.showRunCard(state({ elapsedSeconds: second, distance: (second / 100).toFixed(2) }));
    await seconds(1);
  }
  expect(mockNative.start).toHaveBeenCalledTimes(1);
  expect(mockNative.update.mock.calls.map(([sent]) => sent.elapsedSeconds)).toEqual([5, 10, 15]);
});

test('a runner who stands still sends a sign of life every 30 seconds', async () => {
  for (let second = 0; second <= 60; second++) {
    card.showRunCard(state({ elapsedSeconds: second }));
    await seconds(1);
  }
  expect(mockNative.update.mock.calls.map(([sent]) => sent.elapsedSeconds)).toEqual([30, 60]);
});

test('pausing and closing the loop show at once', async () => {
  card.showRunCard(state());
  card.showRunCard(state({ isPaused: true }));
  card.showRunCard(state());
  card.showRunCard(state({ isLoopClosed: true }));
  await seconds(0);
  expect(mockNative.update).toHaveBeenCalledTimes(3);
});

test('is removed after the updates before it, and the next run gets a new one', async () => {
  const order: string[] = [];
  mockNative.start.mockImplementation(async () => void order.push('start'));
  mockNative.update.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    order.push('update');
  });
  mockNative.end.mockImplementation(async () => void order.push('end'));
  card.showRunCard(state());
  card.showRunCard(state({ isPaused: true }));
  card.removeRunCard();
  card.removeRunCard();
  await seconds(1);
  card.showRunCard(state());
  await seconds(1);
  expect(order).toEqual(['start', 'update', 'end', 'start']);
});

test('Live Activities that fail or are missing never get in the way of a run', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockNative.start.mockRejectedValue(new Error('not allowed'));
  card.showRunCard(state());
  card.removeRunCard();
  await seconds(1);
  expect(mockNative.end).toHaveBeenCalledTimes(1);

  mockHasModule = false;
  loadApp();
  expect(() => {
    card.onRunCardButton('onPause', () => {});
    card.showRunCard(state());
    card.removeRunCard();
  }).not.toThrow();
});

test('the app and the widget agree on what the card shows', () => {
  const read = (path: string) => readFileSync(join(__dirname, '../..', path), 'utf8');
  const attributes = read('modules/live-run-activity/ios/RunActivityAttributes.swift');
  expect(read('targets/live-run/RunActivityAttributes.swift')).toBe(attributes);
  // Every field the app sends exists in Swift, and every button is listened to.
  const module = read('modules/live-run-activity/ios/LiveRunActivityModule.swift');
  for (const field of Object.keys(state())) expect(module).toContain(`@Field var ${field}:`);
  for (const name of read('targets/live-run/_shared/RunIntents.swift').match(/zoneruns\.run\.\w+/g)!) expect(module).toContain(name);
});
