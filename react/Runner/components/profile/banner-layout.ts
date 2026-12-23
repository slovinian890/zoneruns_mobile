/**
 * Where a profile banner draws its hexes: the runner's own tiles in their real
 * places next to each other, but with no map under them, so nobody can tell
 * where that is.
 *
 * Same grid as the map (hexes with a flat top, see hexCellPolygon in
 * services/territoryService.ts), zoomed so the biggest patch of tiles fills
 * the banner. It zooms out as the territory grows.
 */
import type { ProfileTile } from '@/services/profileCardService';

export interface BannerHex {
  /** Centre, in points from the banner's top left corner. */
  x: number;
  y: number;
}

export interface OwnedBannerHex extends BannerHex {
  col: number;
  row: number;
  level: number;
}

export interface BannerLayout {
  /** From the centre of a hex to its corner. */
  radius: number;
  owned: OwnedBannerHex[];
  empty: BannerHex[];
}

interface BannerSize {
  width: number;
  height: number;
  /** Where the middle of the territory goes, as a share of the height. */
  focusY?: number;
}

const SQRT3 = Math.sqrt(3);
const MIN_RADIUS = 9;
/** The biggest a hex gets, as a share of the shorter side. A runner's only tile still has to show around the hero in front of it. */
const MAX_RADIUS = 0.46;
/** How much of the banner the biggest patch may fill. */
const FILL_WIDTH = 0.96;
const FILL_HEIGHT = 0.84;
/** Hex size of a banner that has no tiles to fit. */
const EMPTY_BANNER_RADIUS = 16;
const MAX_TRIED_SPOTS = 100;

const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];

const keyOf = (col: number, row: number) => `${col},${row}`;

// Hex centres for a radius of 1. Rows count north on the map, and y counts down on a screen.
const unitX = (col: number) => 1.5 * col;
const unitY = (col: number, row: number) => -SQRT3 * (col / 2 + row);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The most tiles that touch each other. Of two equal patches, the one that comes first. */
export function biggestPatch(tiles: ProfileTile[]): ProfileTile[] {
  const unvisited = new Map(tiles.map((tile) => [keyOf(tile[0], tile[1]), tile]));
  let biggest: ProfileTile[] = [];

  for (const start of tiles) {
    if (!unvisited.delete(keyOf(start[0], start[1]))) continue;
    const patch = [start];
    for (let i = 0; i < patch.length; i++) {
      const [col, row] = patch[i];
      for (const [dCol, dRow] of NEIGHBOURS) {
        const key = keyOf(col + dCol, row + dRow);
        const neighbour = unvisited.get(key);
        if (!neighbour) continue;
        unvisited.delete(key);
        patch.push(neighbour);
      }
    }
    if (patch.length > biggest.length) biggest = patch;
  }
  return biggest;
}

/** The middle of a patch and how big it is, for hexes with a radius of 1. */
function measure(patch: ProfileTile[]) {
  const xs = patch.map(([col]) => unitX(col));
  const ys = patch.map(([col, row]) => unitY(col, row));
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  return {
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    width: right - left + 2,
    height: bottom - top + SQRT3,
  };
}

/** The tile with the most others around it, for hexes with a radius of 1. `view` is how far the banner reaches from there. */
function busiestSpot(patch: ProfileTile[], view: { side: number; above: number; below: number }) {
  const points = patch.map(([col, row]) => ({ x: unitX(col), y: unitY(col, row) }));
  // Tiles next to each other see nearly the same, so trying some of them is enough and stays fast.
  const step = Math.ceil(points.length / MAX_TRIED_SPOTS);
  let busiest = points[0];
  let mostInView = 0;
  for (let i = 0; i < points.length; i += step) {
    const { x, y } = points[i];
    const inView = points.filter(
      (point) => Math.abs(point.x - x) <= view.side && point.y >= y - view.above && point.y <= y + view.below,
    ).length;
    if (inView <= mostInView) continue;
    mostInView = inView;
    busiest = points[i];
  }
  return busiest;
}

export function layoutBanner(tiles: ProfileTile[], { width, height, focusY = 0.5 }: BannerSize): BannerLayout {
  const patch = biggestPatch(tiles);
  let radius = EMPTY_BANNER_RADIUS;
  let focus = { x: 0, y: 0 };
  if (patch.length > 0) {
    const home = measure(patch);
    const fitting = Math.min((width * FILL_WIDTH) / home.width, (height * FILL_HEIGHT) / home.height);
    radius = clamp(fitting, MIN_RADIUS, MAX_RADIUS * Math.min(width, height));
    // The middle of a long bend or a ring can be empty, so a patch that doesn't fit is shown where most of it is.
    focus = fitting >= MIN_RADIUS
      ? home
      : busiestSpot(patch, {
          side: width / 2 / radius,
          above: (height * focusY) / radius,
          below: (height * (1 - focusY)) / radius,
        });
  }

  const left = width / 2 - focus.x * radius;
  const top = height * focusY - focus.y * radius;
  const levels = new Map(tiles.map(([col, row, level]) => [keyOf(col, row), level]));

  const owned: OwnedBannerHex[] = [];
  const empty: BannerHex[] = [];
  // Every hex of the grid that is at least partly on the banner.
  const firstCol = Math.ceil((-left / radius - 1) / 1.5);
  const lastCol = Math.floor(((width - left) / radius + 1) / 1.5);
  for (let col = firstCol; col <= lastCol; col++) {
    const firstRow = Math.ceil(-((height - top) / radius + SQRT3 / 2) / SQRT3 - col / 2);
    const lastRow = Math.floor((top / radius + SQRT3 / 2) / SQRT3 - col / 2);
    for (let row = firstRow; row <= lastRow; row++) {
      const x = left + unitX(col) * radius;
      const y = top + unitY(col, row) * radius;
      const level = levels.get(keyOf(col, row));
      if (level === undefined) empty.push({ x, y });
      else owned.push({ x, y, col, row, level });
    }
  }
  return { radius, owned, empty };
}

/** 0 to 1, always the same for the same tile. */
function tileNoise(col: number, row: number): number {
  const mixed = Math.imul(col * 73856093, 1) ^ Math.imul(row * 19349663, 1);
  return ((mixed >>> 0) % 997) / 996;
}

/** How solid a tile looks: a stronger tile is brighter, with a little variety between equal ones. */
export function tileOpacity({ col, row, level }: Pick<OwnedBannerHex, 'col' | 'row' | 'level'>): number {
  const strength = clamp((level - 1) / 9, 0, 1);
  return clamp(0.45 + 0.4 * strength + 0.3 * (tileNoise(col, row) - 0.4), 0.35, 0.95);
}
