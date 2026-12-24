import { supabase } from '../supabase';
import { getTilesInBounds } from '../territoryService';

jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
jest.mock('../notificationsService', () => ({ getPlaceLabel: jest.fn(), notifyAttackVictims: jest.fn() }));
jest.mock('../authService', () => ({ getCurrentUser: jest.fn() }));
jest.mock('../offlineQueue', () => ({ offlineQueue: { registerHandler: jest.fn(), enqueue: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

const row = (col: number) => ({ hex_col: col, hex_row: 0, user_id: 'me', hex_skin: 'gold', level: 2, max_level: 3, bounty_total: '40' });

/** A server holding `total` taken tiles that, like the real one, hands out the requested range only. */
const serveTiles = (total: number, failFrom = Infinity) => {
  const query = {
    select: jest.fn(() => query),
    not: jest.fn(() => query),
    range: jest.fn(async (from: number, to: number) =>
      from >= failFrom
        ? { data: null, error: { message: 'offline' } }
        : { data: Array.from({ length: Math.max(0, Math.min(total, to + 1) - from) }, (_, i) => row(from + i)), error: null },
    ),
  } as Record<'select' | 'not' | 'range', jest.Mock>;
  (supabase.rpc as jest.Mock).mockReturnValue(query);
  return query;
};

const load = () => getTilesInBounds({ minLat: 45, minLng: 14, maxLat: 46, maxLng: 15 });

describe('getTilesInBounds', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('asks once when everything fits in one page', async () => {
    const { range } = serveTiles(503);
    expect(await load()).toHaveLength(503);
    expect(range).toHaveBeenCalledTimes(1);
  });

  it('leaves out empty tiles and their outlines, which are most of the answer', async () => {
    const { select, not } = serveTiles(1);
    await load();
    expect(select.mock.calls[0][0]).not.toContain('geojson');
    expect(not).toHaveBeenCalledWith('user_id', 'is', null);
  });

  it('keeps going past 1000 tiles, without gaps or repeats', async () => {
    serveTiles(1813);
    expect((await load())?.map((tile) => tile.hexCol)).toEqual(Array.from({ length: 1813 }, (_, i) => i));
  });

  it('stops at the 4000 tiles the server allows', async () => {
    const { range } = serveTiles(9000);
    expect(await load()).toHaveLength(4000);
    expect(range).toHaveBeenCalledTimes(4);
  });

  it('keeps the own tiles from the first page when a later page fails', async () => {
    serveTiles(1813, 1000);
    expect(await load()).toHaveLength(1000);
  });

  it('says so when nothing could be loaded, so the map keeps what it shows', async () => {
    serveTiles(1813, 0);
    expect(await load()).toBeNull();
  });

  it('passes on the skin and the bounty', async () => {
    serveTiles(1);
    expect((await load())?.[0]).toMatchObject({ hexSkin: 'gold', bountyTotal: 40, level: 2, maxLevel: 3 });
  });
});
