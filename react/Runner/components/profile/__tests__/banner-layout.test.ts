import { biggestPatch, layoutBanner, tileOpacity } from '../banner-layout';
import type { ProfileTile } from '@/services/profileCardService';

const SIZE = { width: 390, height: 270 };

/** Every tile within `rings` steps of the middle one. */
const patchAround = (col: number, row: number, rings: number): ProfileTile[] => {
  const tiles: ProfileTile[] = [];
  for (let dCol = -rings; dCol <= rings; dCol++) {
    for (let dRow = Math.max(-rings, -dCol - rings); dRow <= Math.min(rings, -dCol + rings); dRow++) {
      tiles.push([col + dCol, row + dRow, 1]);
    }
  }
  return tiles;
};

/** `length` tiles from a start, each one step further. */
const line = ([col, row]: [number, number], [dCol, dRow]: [number, number], length: number): ProfileTile[] =>
  Array.from({ length }, (_, i) => [col + i * dCol, row + i * dRow, 1]);

/** Only the outermost tiles of a round patch. */
const ringAround = (col: number, row: number, rings: number): ProfileTile[] => {
  const inside = new Set(patchAround(col, row, rings - 1).map(String));
  return patchAround(col, row, rings).filter((tile) => !inside.has(String(tile)));
};

describe('biggestPatch', () => {
  it('finds the tiles that touch each other', () => {
    const home = patchAround(100, -40, 1);
    expect(biggestPatch([[500, 0, 1], ...home, [501, 0, 1]])).toHaveLength(7);
  });

  it('takes the first of two equal patches', () => {
    expect(biggestPatch([[9, 9, 1], [0, 0, 1]])).toEqual([[9, 9, 1]]);
  });

  it('is empty without tiles', () => {
    expect(biggestPatch([])).toEqual([]);
  });
});

describe('layoutBanner', () => {
  it('puts the middle of the territory in the middle of the banner', () => {
    const { owned } = layoutBanner(patchAround(34567, -12345, 2), SIZE);
    const middle = owned.find(({ col, row }) => col === 34567 && row === -12345)!;
    expect(middle.x).toBeCloseTo(195);
    expect(middle.y).toBeCloseTo(135);
  });

  it('draws a tile to the north higher up', () => {
    const { owned } = layoutBanner([[0, 0, 1], [0, 1, 1]], SIZE);
    const [south, north] = [owned.find(({ row }) => row === 0)!, owned.find(({ row }) => row === 1)!];
    expect(north.x).toBeCloseTo(south.x);
    expect(north.y).toBeLessThan(south.y);
  });

  it('zooms out as the territory grows, until the tiles are too small', () => {
    const radii = [0, 1, 4, 8, 60].map((rings) => layoutBanner(patchAround(0, 0, rings), SIZE).radius);
    expect([...radii].sort((a, b) => b - a)).toEqual(radii);
    expect(radii[4]).toBe(9);
  });

  it.each([[393, 274], [280, 350]])('shows an only tile around the hero that stands in front of it, on %i by %i', (width, height) => {
    const { owned, radius } = layoutBanner([[7, 7, 1]], { width, height });
    expect(owned).toHaveLength(1);
    expect(radius * 2).toBeGreaterThan(240);
    expect(radius * 2).toBeLessThan(width);
  });

  it('keeps the whole patch on the banner while it fits', () => {
    const { owned, radius } = layoutBanner(patchAround(0, 0, 4), SIZE);
    expect(owned).toHaveLength(61);
    for (const { x, y } of owned) {
      expect(x - radius).toBeGreaterThanOrEqual(0);
      expect(x + radius).toBeLessThanOrEqual(SIZE.width);
      expect(y - radius).toBeGreaterThanOrEqual(-radius);
      expect(y + radius).toBeLessThanOrEqual(SIZE.height + radius);
    }
  });

  it('covers the banner to its corners, and nothing far outside it', () => {
    const { owned, empty, radius } = layoutBanner(patchAround(5, 5, 3), SIZE);
    const hexes = [...owned, ...empty];
    for (const [x, y] of [[0, 0], [SIZE.width, 0], [0, SIZE.height], [SIZE.width, SIZE.height], [120, 200]]) {
      expect(hexes.some((hex) => Math.hypot(hex.x - x, hex.y - y) <= radius)).toBe(true);
    }
    expect(hexes.every(({ x, y }) => x > -radius && x < SIZE.width + radius && y > -radius && y < SIZE.height + radius)).toBe(true);
  });

  it.each<[string, ProfileTile[]]>([
    ['an L', [...line([0, 0], [0, 1], 50), ...line([1, 0], [1, 0], 50)]],
    ['a U', [...line([0, 0], [0, 1], 40), ...line([1, 0], [1, 0], 40), ...line([41, 0], [0, 1], 40)]],
    ['a ring', ringAround(0, 0, 40)],
  ])('shows plenty of a territory with an empty middle: %s', (_shape, tiles) => {
    const { owned, radius } = layoutBanner(tiles, SIZE);
    expect(radius).toBe(9);
    expect(biggestPatch(tiles)).toHaveLength(tiles.length);
    expect(owned.length).toBeGreaterThan(12);
  });

  it('shows an empty grid to a runner without tiles', () => {
    const { owned, empty } = layoutBanner([], SIZE);
    expect(owned).toEqual([]);
    expect(empty.length).toBeGreaterThan(50);
  });
});

describe('tileOpacity', () => {
  it('stays readable and the same for the same tile', () => {
    for (const [col, row] of patchAround(34000, -9000, 6)) {
      const opacity = tileOpacity({ col, row, level: 1 });
      expect(opacity).toBeGreaterThanOrEqual(0.35);
      expect(opacity).toBeLessThanOrEqual(0.95);
      expect(tileOpacity({ col, row, level: 1 })).toBe(opacity);
      expect(tileOpacity({ col, row, level: 10 })).toBeGreaterThan(opacity);
    }
  });
});
