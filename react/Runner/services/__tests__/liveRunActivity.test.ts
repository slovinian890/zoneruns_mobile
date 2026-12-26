/** Drives the lock-screen card the way a run does: once a second, on a made-up iPhone. */
import { readFileSync } from 'fs';
import { join } from 'path';

import type { RunCardState } from '../liveRunActivity';
import type { CardMap } from '../runCardMap';

const mockNative = { start: jest.fn(), update: jest.fn(), finish: jest.fn(), end: jest.fn(), saveMap: jest.fn(), addListener: jest.fn() };
const mockMakeCardMap = jest.fn();
jest.mock('../runCardMap', () => ({ CARD_MAP: { width: 150, height: 130 }, makeCardMap: (...args: unknown[]) => mockMakeCardMap(...args) }));
let mockHasModule = true;
jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: () => (mockHasModule ? mockNative : null) }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

let card: typeof import('../liveRunActivity');
const loadApp = () => jest.isolateModules(() => { card = jest.requireActual('../liveRunActivity'); });

const state = (more: Partial<RunCardState> = {}): RunCardState => ({
  startedAtMs: 0, elapsedSeconds: 0, distance: '0.00', pace: '0:00', tiles: 0,
  hint: 'Run a loop', progress: 0, isLoopClosed: false, isPaused: false, isOffline: false, canEnd: false,
  colors: ['#4FC3F7'], isMap: false, picture: '', title: '', action: '', ...more,
});
const seconds = (count: number) => jest.advanceTimersByTimeAsync(count * 1000);

beforeEach(() => {
  jest.useFakeTimers();
  Object.values(mockNative).forEach((fn) => fn.mockReset());
  [mockNative.start, mockNative.update, mockNative.finish, mockNative.end].forEach((fn) => fn.mockResolvedValue(undefined));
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

test('a run that ends keeps its card until it was seen in the app', async () => {
  card.showRunCard(state());
  card.showRunCardSaving(state({ title: 'Saving your run' }));
  // The screen of the run closes now, and that must not take the card away.
  card.removeRunCard();
  card.finishRunCard(state({ title: 'Run saved' }), true);
  await seconds(0);
  expect(mockNative.update.mock.calls.at(-1)[0].title).toBe('Saving your run');
  expect(mockNative.finish).toHaveBeenCalledWith(expect.objectContaining({ title: 'Run saved' }), 4);
  expect(mockNative.end).not.toHaveBeenCalled();
  card.removeFinishedRunCard();
  card.removeFinishedRunCard();
  await seconds(0);
  expect(mockNative.end).toHaveBeenCalledTimes(1);
});

test('a run that could not be saved stays there until it is, and the next run is not touched by it', async () => {
  card.showRunCard(state());
  card.showRunCardSaving(state({ title: 'Saving your run' }));
  card.finishRunCard(state({ title: 'Not saved' }), false);
  card.finishRunCard(state({ title: 'Run saved' }), true);
  await seconds(0);
  expect(mockNative.finish.mock.calls.map(([, minutes]) => minutes)).toEqual([0, 4]);
  card.showRunCard(state());
  card.removeFinishedRunCard();
  await seconds(0);
  expect(mockNative.start).toHaveBeenCalledTimes(2);
  expect(mockNative.end).not.toHaveBeenCalled();
});

describe('the map', () => {
  const streets = (isComplete = true): CardMap => ({ ground: '#000000', shapes: [], isComplete });
  const input = { route: [{ latitude: 46, longitude: 14 }], crossed: [], color: '#4FC3F7' };
  beforeEach(() => {
    let count = 0;
    mockMakeCardMap.mockReset().mockResolvedValue(streets());
    mockNative.saveMap.mockImplementation(async () => `map-${++count}.jpg`);
  });

  test('is drawn again every 10 seconds, and starts empty for the next run', async () => {
    expect(card.getRunCardMap(input)).toBe('');
    await seconds(1);
    expect(card.getRunCardMap(input)).toBe('map-1.jpg');
    await seconds(9);
    card.getRunCardMap(input);
    await seconds(1);
    expect(card.getRunCardMap(input)).toBe('map-2.jpg');
    expect(card.getRunCardMap({ ...input, route: [{ latitude: 46, longitude: 14 }] })).toBe('');
  });

  test('keeps its streets for a minute when new ones cannot be loaded, then follows the run without them', async () => {
    card.getRunCardMap(input);
    await seconds(10);
    mockMakeCardMap.mockResolvedValue(streets(false));
    for (let i = 0; i < 4; i++) {
      card.getRunCardMap(input);
      await seconds(10);
    }
    expect(card.getRunCardMap(input)).toBe('map-1.jpg');
    await seconds(20);
    card.getRunCardMap(input);
    await seconds(1);
    expect(card.getRunCardMap(input)).not.toBe('map-1.jpg');
  });

  test('gives way to the other look when the card cannot get at it', async () => {
    mockNative.saveMap.mockResolvedValue(null);
    card.getRunCardMap(input);
    await seconds(1);
    expect(card.getRunCardMap(input)).toBeNull();
  });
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
  const read = (path: string) => readFileSync(join(__dirname, '../..', path), 'utf8').replace(/\r\n/g, '\n');
  const attributes = read('modules/live-run-activity/ios/RunActivityAttributes.swift');
  expect(read('targets/live-run/RunActivityAttributes.swift')).toBe(attributes);
  // Every field the app sends exists in Swift, and every button is listened to.
  const module = read('modules/live-run-activity/ios/LiveRunActivityModule.swift');
  for (const field of Object.keys(state())) expect(module).toContain(`@Field var ${field}:`);
  for (const field of Object.keys(state())) if (field !== 'startedAtMs') expect(attributes).toContain(`var ${field}:`);
  // What is written down in two places because Swift and TypeScript can't share it.
  const widget = read('targets/live-run/LiveRunWidget.swift');
  expect(widget).toContain(`trailSteps = ${card.TRAIL_STEPS}\n`);
  const [, width, height] = read('services/runCardMap.ts').match(/CARD_MAP = \{ width: (\d+), height: (\d+) \}/)!;
  expect(widget).toContain(`mapSize = CGSize(width: ${width}, height: ${height})`);
  const [folder] = JSON.parse(read('app.json')).expo.ios.entitlements['com.apple.security.application-groups'];
  expect(attributes).toContain(`"${folder}"`);
  for (const name of read('targets/live-run/_shared/RunIntents.swift').match(/zoneruns\.run\.\w+/g)!) expect(module).toContain(name);
});
