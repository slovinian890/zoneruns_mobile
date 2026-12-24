import { getRunnerDiscovery } from '../runnerDiscoveryService';

// authService builds an OAuth redirect URI at import time, which needs the app manifest.
jest.mock('../authService', () => ({ getCurrentUser: async () => ({ id: 'me' }) }));

const mockWeekly = jest.fn();
jest.mock('../leaderboardService', () => ({
  getTileBoard: async ({ period }: { period: string }) => (period === 'week' ? mockWeekly() : []),
}));

const mockRpc = jest.fn();
jest.mock('../supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

const runner = (id: string) => ({ id, username: id, display_name: null, avatar_url: null });
const topRunner = (id: string, rank: number) => ({ id, name: id, username: id, avatarUrl: null, color: null, memberCount: null, rank, tiles: 12 });

describe('getRunnerDiscovery', () => {
  beforeEach(() => mockWeekly.mockResolvedValue([topRunner('a', 1), topRunner('b', 2)]));

  it('lists the suggestions the server gives', async () => {
    mockRpc.mockImplementation(async (name: string) =>
      name === 'get_runners_to_follow'
        ? { data: [{ ...runner('c'), last_run_at: '2026-12-22T10:00:00Z' }], error: null }
        : { data: false, error: null },
    );
    const { suggestedRunners, topRunners } = await getRunnerDiscovery();
    expect(suggestedRunners).toEqual([{ ...runner('c'), lastRunAt: '2026-12-22T10:00:00Z' }]);
    expect(topRunners.map(({ id }) => id)).toEqual(['a', 'b']);
  });

  it('leaves blocked people out of the top runners, and still shows them without suggestions', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockRpc.mockImplementation(async (name: string, args: { other?: string }) =>
      name === 'get_runners_to_follow' ? { data: null, error: { message: 'offline' } } : { data: args.other === 'a', error: null },
    );
    const { suggestedRunners, topRunners } = await getRunnerDiscovery();
    expect(suggestedRunners).toEqual([]);
    expect(topRunners.map(({ id }) => id)).toEqual(['b']);
  });
});
