import { applyReaction, getRunCards } from '../runCardsService';

const mockRpc = jest.fn();
jest.mock('../supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));

describe('getRunCards', () => {
  it('gives the run its numbers and the card its tiles', async () => {
    mockRpc.mockResolvedValue({
      data: [{
        run_id: 'r1', route: null, center: [14.51, 46.06], tiles: null, captured_count: 3, weakened_count: 1, cleared_count: 0,
        rank_runs: 100, group_name: 'garaza', distance_km: 3.5, duration: '00:21:00', pace: '6:00',
        run_date: '2026-12-23', run_time: '17:03:44', trail_color: '#009688',
      }],
      error: null,
    });
    const { r1 } = await getRunCards(['r1']);
    expect(mockRpc).toHaveBeenCalledWith('get_run_cards', { p_run_ids: ['r1'] });
    expect(r1).toMatchObject({ route: null, tiles: [], captured: 3, weakened: 1, groupName: 'garaza' });
    expect(r1.run).toEqual({
      distance_km: 3.5, duration: '00:21:00', pace: '6:00', run_date: '2026-12-23', run_time: '17:03:44', trail_color: '#009688',
    });
  });

  it('gives no cards when they can’t be loaded', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockRpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    expect(await getRunCards(['r1'])).toEqual({});
  });
});

describe('applyReaction', () => {
  it('adds, switches and takes back a reaction', () => {
    const added = applyReaction({ counts: { fire: 2 }, mine: null, total: 2 }, 'crown');
    expect(added).toEqual({ counts: { fire: 2, crown: 1 }, mine: 'crown', total: 3 });
    const switched = applyReaction(added, 'fire');
    expect(switched).toEqual({ counts: { fire: 3, crown: 0 }, mine: 'fire', total: 3 });
    expect(applyReaction(switched, 'fire')).toEqual({ counts: { fire: 2, crown: 0 }, mine: null, total: 2 });
  });

  it('keeps a plain total when the server has no reactions yet', () => {
    expect(applyReaction({ counts: null, mine: null, total: 4 }, 'fire')).toEqual({ counts: null, mine: 'fire', total: 5 });
  });
});
