/** Where on the map a runner's territory is, and the way there: "Show on the map". */
import { useRouter, useSegments } from 'expo-router';

import { biggestPatch } from '@/components/profile/banner-layout';
import type { ProfileTile } from '@/services/profileCardService';
import { HEX_SIZE_M, type HexCellId } from '@/services/territoryService';

export interface MapSpot {
  latitude: number;
  longitude: number;
}

/** What the Run tab gets when it should show a spot. */
export type MapJumpParams = {
  mapLat?: string;
  mapLng?: string;
  /** Different for every jump, so the Run tab can tell a new one from one it already made. */
  mapJump?: string;
};

const EARTH_RADIUS_M = 6378137;
const SQRT3 = Math.sqrt(3);

const toDegrees = (radians: number) => (radians * 180) / Math.PI;

/** The centre of a hex. The way back from latLngToHexCell in services/territoryService.ts. */
export function hexCellToLatLng({ col, row }: HexCellId): MapSpot {
  const x = 1.5 * col * HEX_SIZE_M;
  const y = SQRT3 * (row + col / 2) * HEX_SIZE_M;
  return {
    latitude: toDegrees(2 * Math.atan(Math.exp(y / EARTH_RADIUS_M)) - Math.PI / 2),
    longitude: toDegrees(x / EARTH_RADIUS_M),
  };
}

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The tile nearest to the middle of a patch. Always one of its own, also when the patch is a ring or a long line. */
function middleTile(patch: ProfileTile[]): HexCellId {
  const middleCol = average(patch.map(([col]) => col));
  const middleRow = average(patch.map(([, row]) => row));
  // Columns and rows are not at a right angle, so the distance needs the mixed term.
  const distance = ([col, row]: ProfileTile) => {
    const dCol = col - middleCol;
    const dRow = row - middleRow;
    return dCol * dCol + dCol * dRow + dRow * dRow;
  };
  const [col, row] = patch.reduce((nearest, tile) => (distance(tile) < distance(nearest) ? tile : nearest));
  return { col, row };
}

/** The middle of the runner's biggest patch of tiles. Null without tiles. */
export function territorySpot(tiles: ProfileTile[]): MapSpot | null {
  const patch = biggestPatch(tiles);
  return patch.length > 0 ? hexCellToLatLng(middleTile(patch)) : null;
}

/** Reads a spot from route params, which are text. Null when they don't hold a real place. */
export function parseMapSpot(latitude?: string, longitude?: string): MapSpot | null {
  if (!latitude || !longitude) return null;
  const spot = { latitude: Number(latitude), longitude: Number(longitude) };
  const isRealPlace = Math.abs(spot.latitude) <= 90 && Math.abs(spot.longitude) <= 180;
  return isRealPlace ? spot : null;
}

/**
 * Gives a function that opens Compete on the middle of the biggest patch of
 * these tiles. Without tiles it does nothing. During a run the Run tab stays
 * as it is and says so.
 */
export function useOpenTerritoryOnMap(): (tiles: ProfileTile[]) => void {
  const router = useRouter();
  const isOnATab = useSegments()[0] === '(tabs)';

  return (tiles) => {
    const spot = territorySpot(tiles);
    if (!spot) return;
    const params: MapJumpParams = {
      mapLat: String(spot.latitude),
      mapLng: String(spot.longitude),
      mapJump: String(Date.now()),
    };
    const runTab = { pathname: '/(tabs)', params } as const;
    if (isOnATab) {
      router.navigate(runTab);
    } else {
      // Back to the tabs that are already there. Navigating would open a second
      // set on top, whose Run tab doesn't know about a run in the first.
      router.dismissTo(runTab);
    }
  };
}
