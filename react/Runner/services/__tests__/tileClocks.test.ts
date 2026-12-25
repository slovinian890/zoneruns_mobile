import { supabase } from '../supabase';
import { formatTimeLeft, formatTimeLeftShort, getTileClocks, urgencyOf } from '../tileClocks';

jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn() } }));

it('counts in days, and in hours on the last one', () => {
  expect([240, 239, 217, 216, 25, 24].map(formatTimeLeft)).toEqual(['10 days', '10 days', '10 days', '9 days', '2 days', '1 day']);
  expect([23, 2, 1, 0].map(formatTimeLeft)).toEqual(['23 hours', '2 hours', '1 hour', '1 hour']);
  expect([240, 25, 24, 23, 0].map(formatTimeLeftShort)).toEqual(['10 d', '2 d', '1 d', '23 h', '1 h']);
});

it('gets more urgent as the time runs out', () => {
  expect([240, 73, 72, 24, 23, 0].map(urgencyOf)).toEqual(['calm', 'calm', 'soon', 'soon', 'now', 'now']);
});

it('asks for everybody’s tiles in an area, or for yours everywhere', async () => {
  jest.mocked(supabase.rpc).mockResolvedValue({ data: [], error: null } as never);
  await getTileClocks({ minLat: 1, minLng: 2, maxLat: 3, maxLng: 4 });
  expect(supabase.rpc).toHaveBeenLastCalledWith('get_tile_clocks_in_bounds', { min_lat: 1, min_lng: 2, max_lat: 3, max_lng: 4 });
  await getTileClocks();
  expect(supabase.rpc).toHaveBeenLastCalledWith('get_tile_clocks');
});

it('says so when the clocks could not be loaded', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(supabase.rpc).mockResolvedValueOnce({ data: [[1, 2, 240]], error: null } as never);
  expect(await getTileClocks()).toEqual([[1, 2, 240]]);
  jest.mocked(supabase.rpc).mockResolvedValueOnce({ data: null, error: { message: 'offline' } } as never);
  expect(await getTileClocks()).toBeNull();
});
