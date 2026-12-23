import { hexCellToLatLng, parseMapSpot, territorySpot } from '../map-spot';
import type { ProfileTile } from '@/services/profileCardService';
import { latLngToHexCell } from '@/services/territoryService';

const cellAt = (tiles: ProfileTile[]) => {
  const spot = territorySpot(tiles)!;
  return latLngToHexCell(spot.latitude, spot.longitude);
};

describe('hexCellToLatLng', () => {
  it.each([
    ['Ljubljana', 46.0569, 14.5058],
    ['south and west', -33.8688, -70.6693],
    ['null island', 0, 0],
  ])('comes back to the same hex in %s', (_, latitude, longitude) => {
    const cell = latLngToHexCell(latitude, longitude);
    const centre = hexCellToLatLng(cell);
    expect(latLngToHexCell(centre.latitude, centre.longitude)).toEqual(cell);
    // Within one hex of where it started.
    expect(centre.latitude).toBeCloseTo(latitude, 2);
    expect(centre.longitude).toBeCloseTo(longitude, 2);
  });
});

describe('territorySpot', () => {
  it('has no spot without tiles', () => {
    expect(territorySpot([])).toBeNull();
  });

  it('is the middle of a line of tiles', () => {
    expect(cellAt([[10, 5, 1], [11, 5, 1], [12, 5, 1]])).toEqual({ col: 11, row: 5 });
  });

  it('goes to the biggest patch, not to somewhere between two', () => {
    expect(cellAt([[900, 900, 1], [10, 5, 1], [11, 5, 1], [12, 5, 1]])).toEqual({ col: 11, row: 5 });
  });

  it('stays on an own tile when the middle of a ring is empty', () => {
    const ring: ProfileTile[] = [[1, 0, 1], [0, 1, 1], [-1, 1, 1], [-1, 0, 1], [0, -1, 1], [1, -1, 1]];
    const { col, row } = cellAt(ring);
    expect(ring.some(([c, r]) => c === col && r === row)).toBe(true);
  });
});

describe('parseMapSpot', () => {
  it('reads what the profile sends', () => {
    expect(parseMapSpot('46.0569', '14.5058')).toEqual({ latitude: 46.0569, longitude: 14.5058 });
  });

  it.each([[undefined, undefined], ['46', undefined], ['abc', '14'], ['146', '14'], ['46', '500']])(
    'refuses %s, %s',
    (latitude, longitude) => {
      expect(parseMapSpot(latitude, longitude)).toBeNull();
    },
  );
});
