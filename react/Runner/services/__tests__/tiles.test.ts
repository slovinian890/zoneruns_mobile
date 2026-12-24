import { formatTileChange, formatTiles, tilesFromArea } from '../tiles';

it('writes numbers of tiles', () => {
  expect(formatTiles(1)).toBe('1 tile');
  expect(formatTiles(0)).toBe('0 tiles');
  expect(formatTiles(1565)).toBe('1,565 tiles');
  expect(formatTileChange(204)).toBe('+204 tiles');
  expect(formatTileChange(-1)).toBe('−1 tile');
});

it('turns an area into tiles, and never into none when there is some land', () => {
  expect(tilesFromArea(0)).toBe(0);
  expect(tilesFromArea(150)).toBe(1);
  expect(tilesFromArea(23400)).toBe(10);
  expect(tilesFromArea(-4680)).toBe(-2);
});
