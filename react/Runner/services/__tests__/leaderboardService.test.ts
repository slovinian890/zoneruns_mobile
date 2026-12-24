import type * as LeaderboardService from '../leaderboardService';

const mockRpc = jest.fn();
jest.mock('../supabase', () => ({ supabase: { rpc: (...call: unknown[]) => mockRpc(...call) } }));

/** Fresh each time: it remembers whether the server has the new function. */
let service: typeof LeaderboardService;
beforeEach(() => {
  mockRpc.mockReset();
  jest.resetModules();
  service = require('../leaderboardService');
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

it('reads a board in tiles', async () => {
  mockRpc.mockResolvedValue({
    data: [{ id: 'g1', name: 'Night Owls', username: null, avatar_url: null, color: '#FFFFFF', member_count: 4, tiles: 12, rank: 1 }],
    error: null,
  });
  const board = await service.getTileBoard({ of: 'groups', period: 'week', limit: 3 });
  expect(mockRpc).toHaveBeenCalledWith('get_tile_board', { p_groups: true, p_week: true, p_limit: 3 });
  expect(board).toEqual([
    { id: 'g1', name: 'Night Owls', username: null, avatarUrl: null, color: '#FFFFFF', memberCount: 4, tiles: 12, rank: 1 },
  ]);
});

it('falls back to the old boards while the server has no tile board, and asks for it only once', async () => {
  mockRpc.mockImplementation(async (name: string) =>
    name === 'get_tile_board'
      ? { data: null, error: { code: 'PGRST202', message: 'missing' } }
      : { data: [{ user_id: 'u1', display_name: 'Ana', username: 'ana', area_m2: 23400, rank: 1 }], error: null },
  );
  const board = await service.getTileBoard({ of: 'runners', period: 'all-time' });
  expect(board).toMatchObject([{ id: 'u1', name: 'Ana', tiles: 10, rank: 1 }]);
  await service.getTileBoard({ of: 'runners', period: 'all-time' });
  expect(mockRpc.mock.calls.map(([name]) => name)).toEqual(['get_tile_board', 'get_territory_leaderboard', 'get_territory_leaderboard']);
});

it('is null when the board can not be loaded', async () => {
  mockRpc.mockResolvedValue({ data: null, error: { code: '500', message: 'offline' } });
  expect(await service.getTileBoard({ of: 'runners', period: 'week' })).toBeNull();
});

it('writes places', () => {
  expect([1, 2, 3, 4, 11, 12, 13, 21, 102, 111].map(service.formatPlace)).toEqual([
    '1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '102nd', '111th',
  ]);
});
