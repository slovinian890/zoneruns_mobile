import { crossedTiles, drawCardMap, fitRoute, makeCardMap, piecesFor, type MapPoint } from '../runCardMap';
import { readPiece } from '../streetTiles';
import { wayBackSteps } from '../territoryService';

jest.mock('../supabase', () => ({ supabase: {} }));

const START: MapPoint = { latitude: 46.0514, longitude: 14.506 };
const away = (north: number, east: number): MapPoint => ({
  latitude: START.latitude + north / 111_320,
  longitude: START.longitude + east / 77_300,
});
const SIZE = { width: 150, height: 130 };
const color = '#4FC3F7';

// ── A map piece, written the way the server writes it ──
const number = (value: number): number[] => (value < 128 ? [value] : [(value % 128) + 128, ...number(Math.floor(value / 128))]);
const block = (field: number, bytes: number[]) => [...number(field * 8 + 2), ...number(bytes.length), ...bytes];
const text = (word: string) => [...word].map((letter) => letter.charCodeAt(0));
const zigzag = (value: number) => (value < 0 ? -value * 2 - 1 : value * 2);
const layer = (name: string, shape: number, about: [string, string][], commands: number[]) =>
  block(3, [
    ...block(1, text(name)),
    ...block(2, [...block(2, about.flatMap((_, i) => [i, i])), ...number(3 * 8), shape, ...block(4, commands.flatMap(number))]),
    ...about.flatMap(([key]) => block(3, text(key))),
    ...about.flatMap(([, value]) => block(4, block(1, text(value)))),
    ...number(5 * 8),
    ...number(4096),
  ]);
const moveTo = 9;
const lineTo = (count: number) => count * 8 + 2;
const close = 15;

describe('readPiece', () => {
  it('reads streets and areas, and leaves out what is not drawn', () => {
    const bytes = new Uint8Array([
      ...layer('transportation', 2, [['class', 'primary']], [moveTo, zigzag(0), zigzag(2048), lineTo(2), zigzag(4096), zigzag(0), zigzag(0), zigzag(-1024)]),
      ...layer('water', 3, [['class', 'river']], [moveTo, 0, 0, lineTo(2), zigzag(4096), 0, 0, zigzag(4096), close]),
      ...layer('transportation', 2, [['class', 'primary'], ['brunnel', 'tunnel']], [moveTo, 0, 0, lineTo(1), zigzag(10), 0]),
      ...layer('poi', 1, [['class', 'shop']], [moveTo, 0, 0]),
    ]);
    expect(readPiece(bytes)).toEqual([
      { kind: 'road', isArea: false, lines: [[0, 0.5, 1, 0.5, 1, 0.25]] },
      { kind: 'water', isArea: true, lines: [[0, 0, 1, 0, 1, 1, 0, 0]] },
    ]);
  });

  it('says so when a piece arrived only in part', () => {
    expect(() => readPiece(new Uint8Array([26, 200]))).toThrow();
  });
});

describe('the picture', () => {
  const routes = {
    'a run that just began': [START, away(5, 0)],
    'a round in town': [START, away(300, 200), away(0, 500), away(-200, 100)],
    'a long way in one direction': [START, away(9000, 800)],
  };
  it.each(Object.entries(routes))('has all of %s on it, and is covered by map pieces', (_, route) => {
    const view = fitRoute(route);
    const pieces = piecesFor(view);
    expect(pieces.length).toBeLessThanOrEqual(4);
    const shapes = drawCardMap({ route, crossed: crossedTiles(route), color }, [], view);
    for (const { lines } of shapes) {
      for (const line of lines) {
        line.forEach((at, i) => {
          expect(at).toBeGreaterThanOrEqual(0);
          expect(at).toBeLessThanOrEqual(i % 2 ? SIZE.height : SIZE.width);
        });
      }
    }
    const size = view.scale / 2 ** pieces[0].zoom;
    const xs = pieces.map(({ x }) => x);
    expect(Math.min(...xs) * size).toBeLessThanOrEqual(view.left);
    expect((Math.max(...xs) + 1) * size).toBeGreaterThanOrEqual(view.left + SIZE.width);
  });

  it('keeps the streets where they are while the run hardly grows', () => {
    const route = [START, away(300, 200), away(0, 500)];
    expect(fitRoute([...route, away(0, 502)])).toEqual(fitRoute(route));
  });

  it('puts every tile under the point that crossed it', () => {
    const route = [START];
    const view = fitRoute(route);
    const [tile] = drawCardMap({ route, crossed: crossedTiles(route), color }, [], view)[0].lines;
    const start = drawCardMap({ route: [START, START], crossed: [], color }, [], view).at(-1)!.lines[0];
    const middle = (line: number[], at: number) => {
      const values = line.filter((_, i) => i % 2 === at);
      return (Math.min(...values) + Math.max(...values)) / 2;
    };
    const radius = (Math.max(...tile.filter((_, i) => i % 2 === 0)) - Math.min(...tile.filter((_, i) => i % 2 === 0))) / 2;
    expect(Math.hypot(middle(tile, 0) - middle(start, 0), middle(tile, 1) - middle(start, 1))).toBeLessThanOrEqual(radius / 0.94 + 0.2);
  });

  it('still shows the run without internet', async () => {
    const offline = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const map = await makeCardMap({ route: [START, away(100, 0)], crossed: [], color });
    expect(map?.isComplete).toBe(false);
    expect(map?.shapes.length).toBeGreaterThan(0);
    expect(await makeCardMap({ route: [], crossed: [], color })).toBeNull();
    offline.mockRestore();
  });
});

it('fills the trail on the way back, and all of it only for a closed loop', () => {
  expect(wayBackSteps(50, 50, false, 16)).toBe(0);
  expect(wayBackSteps(1000, 1000, false, 16)).toBe(0);
  expect(wayBackSteps(1000, 500, false, 16)).toBe(8);
  expect(wayBackSteps(1000, 1, false, 16)).toBe(15);
  expect(wayBackSteps(1000, 30, true, 16)).toBe(16);
});
