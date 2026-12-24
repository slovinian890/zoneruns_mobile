/** Numbers of tiles in words. Everything in the app is counted in tiles, never in m². */

/** Ground covered by one tile in Slovenia. Tiles grow a little towards the equator, by about 2% for every degree. */
const TILE_AREA_M2 = 2340;

const count = (tiles: number): string => Math.abs(tiles).toLocaleString('en-US');

export const tileWord = (tiles: number): string => (Math.abs(tiles) === 1 ? 'tile' : 'tiles');

/** "1 tile", "1,565 tiles" */
export const formatTiles = (tiles: number): string => `${count(tiles)} ${tileWord(tiles)}`;

/** "+204 tiles", "−3 tiles" */
export const formatTileChange = (tiles: number): string => `${tiles < 0 ? '−' : '+'}${formatTiles(tiles)}`;

/** For the server functions that still answer in m². Some land is always at least one tile. */
export function tilesFromArea(areaM2: number): number {
  if (areaM2 === 0) return 0;
  return Math.sign(areaM2) * Math.max(1, Math.round(Math.abs(areaM2) / TILE_AREA_M2));
}
