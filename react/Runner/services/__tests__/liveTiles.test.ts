import { getLiveRuns, shareLiveRun } from '../liveTiles';
import { supabase } from '../supabase';
import { latLngToHexCell } from '../territoryService';

jest.mock('expo-crypto', () => ({ randomUUID: () => 'this-run' }));
jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn() } }));

const rpc = jest.mocked(supabase.rpc) as unknown as jest.Mock;
const settle = () => new Promise((resolve) => setImmediate(resolve));
const start = { latitude: 46.05, longitude: 14.5 };
/** About 111 m for every 0.001. */
const north = (thousandths: number) => ({ latitude: 46.05 + thousandths / 1000, longitude: 14.5 });
const tileAt = (point: { latitude: number; longitude: number }) => {
  const { col, row } = latLngToHexCell(point.latitude, point.longitude);
  return [col, row];
};
const sentTiles = () => rpc.mock.calls.filter(([name]) => name === 'share_live_tiles').map(([, args]) => args.p_tiles);

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: null, error: null });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

it('never sends the tiles around the start, also on the way back', async () => {
  const share = shareLiveRun('friends');
  share.cross(start, start);
  share.cross(north(1), start);
  expect(rpc).not.toHaveBeenCalled();
  share.cross(north(3), start);
  await settle();
  share.cross(north(-1), start);
  await settle();
  expect(rpc.mock.calls).toEqual([
    ['share_live_tiles', { p_run_key: 'this-run', p_audience: 'friends', p_tiles: [tileAt(north(3))] }],
  ]);
});

it('sends tiles that didn’t arrive together with the next one, in order', async () => {
  const share = shareLiveRun('everyone');
  rpc.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
  share.cross(north(3), start);
  await settle();
  share.cross(north(4), start);
  await settle();
  expect(sentTiles()).toEqual([[tileAt(north(3))], [tileAt(north(3)), tileAt(north(4))]]);
});

it('stops only after a tile that was on its way, and sends nothing after that', async () => {
  let arrive = (_: unknown) => {};
  rpc.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
  const share = shareLiveRun('everyone');
  share.cross(north(3), start);
  share.cross(north(4), start);
  const stopped = share.stop();
  await settle();
  expect(rpc).toHaveBeenCalledTimes(1);
  arrive({ data: null, error: null });
  await stopped;
  share.cross(north(5), start);
  await settle();
  expect(rpc.mock.calls.map(([name]) => name)).toEqual(['share_live_tiles', 'stop_live_run']);
});

it('says when the runs couldn’t be loaded', async () => {
  rpc.mockResolvedValueOnce({ data: { success: false, reason: 'needs_premium' }, error: null });
  expect(await getLiveRuns({ col: 1, row: 2 })).toBeNull();
  rpc.mockResolvedValueOnce({ data: { success: true, runs: [] }, error: null });
  expect(await getLiveRuns({ col: 1, row: 2 })).toEqual([]);
  expect(rpc).toHaveBeenLastCalledWith('get_live_runs', { p_col: 1, p_row: 2 });
});
