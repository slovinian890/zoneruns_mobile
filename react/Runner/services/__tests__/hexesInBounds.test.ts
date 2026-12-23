import { supabase } from '../supabase';
import { getHexesInBounds } from '../territoryService';

jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
jest.mock('../notificationsService', () => ({ getPlaceLabel: jest.fn(), notifyAttackVictims: jest.fn() }));
jest.mock('../authService', () => ({ getCurrentUser: jest.fn() }));
jest.mock('../offlineQueue', () => ({ offlineQueue: { registerHandler: jest.fn(), enqueue: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

const row = (col: number) => ({ hex_col: col, hex_row: 0, hex_skin: 'gold', geojson: '{"type":"Polygon","coordinates":[]}' });

/** A server holding `total` hexes that, like the real one, hands out the requested range only. */
const serveHexes = (total: number, failFrom = Infinity) => {
  const range = jest.fn(async (from: number, to: number) =>
    from >= failFrom
      ? { data: null, error: { message: 'offline' } }
      : { data: Array.from({ length: Math.max(0, Math.min(total, to + 1) - from) }, (_, i) => row(from + i)), error: null },
  );
  (supabase.rpc as jest.Mock).mockReturnValue({ range });
  return range;
};

const load = () => getHexesInBounds(45, 14, 46, 15);

describe('getHexesInBounds', () => {
  it('asks once when everything fits in one page', async () => {
    const range = serveHexes(503);
    expect(await load()).toHaveLength(503);
    expect(range).toHaveBeenCalledTimes(1);
  });

  it('keeps going past 1000 hexes, without gaps or repeats', async () => {
    serveHexes(1813);
    const cols = (await load()).map((hex) => hex.hexCol);
    expect(cols).toEqual(Array.from({ length: 1813 }, (_, i) => i));
  });

  it('stops at the 4000 hexes the server allows', async () => {
    const range = serveHexes(9000);
    expect(await load()).toHaveLength(4000);
    expect(range).toHaveBeenCalledTimes(4);
  });

  it('keeps the owned hexes from the first page when a later page fails', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    serveHexes(1813, 1000);
    expect(await load()).toHaveLength(1000);
  });

  it('passes on the skin the tile should wear', async () => {
    serveHexes(1);
    expect((await load())[0].hexSkin).toBe('gold');
  });
});
