import { groupLevelDrops, territoryResultMessage } from '../territoryService';
import type { ClaimTerritoryResult } from '../supabase';

function result(overrides: Partial<ClaimTerritoryResult> = {}): ClaimTerritoryResult {
  return { success: true, ...overrides };
}

describe('territoryResultMessage', () => {
  it('says nothing when the run changed nothing', () => {
    expect(territoryResultMessage(result({ claim_mode: 'path', claimed_hex_count: 0 }), false)).toBeNull();
  });

  it('says how many tiles a run took, along its path or inside a loop', () => {
    expect(territoryResultMessage(result({ claim_mode: 'path', claimed_hex_count: 4 }), false)).toEqual({ title: 'You took 4 tiles', message: '' });
    expect(territoryResultMessage(result({ claimed_area_m2: 7020, claimed_hex_count: 1 }), false)?.title).toBe('You took 1 tile');
  });

  it('works the tiles out of the area when the server sends no count', () => {
    expect(territoryResultMessage(result({ claimed_area_m2: 7020 }), false)?.title).toBe('You took 3 tiles');
  });

  it('still reports a run that only weakened, cleared or raised tiles', () => {
    const weakened = territoryResultMessage(result({ claim_mode: 'path', claimed_hex_count: 0, weakened_count: 1 }), false);
    expect(weakened).toEqual({ title: 'Your run counted', message: 'You weakened 1 tile of other runners.' });
    const cleared = territoryResultMessage(result({ claimed_hex_count: 0, stolen: [{ user_id: 'v1', area_m2: 150, zones_lost: 1 }] }), false);
    expect(cleared?.message).toBe('You cleared 1 tile from another runner. Nobody owns it now.');
    expect(territoryResultMessage(result({ claimed_hex_count: 0, leveled_up_hex_count: 2 }), false)?.message).toBe('2 tiles of yours went up a level.');
  });

  it('puts everything that happened on its own line', () => {
    const r = territoryResultMessage(
      result({
        claimed_hex_count: 2,
        weakened_count: 3,
        bounty_earned: 10,
        night_bonus: true,
        stolen: [
          { user_id: 'v1', area_m2: 300, zones_lost: 2 },
          { user_id: 'v2', area_m2: 150, zones_lost: 1 },
        ],
      }),
      false,
    );
    expect(r?.title).toBe('You took 2 tiles');
    expect(r?.message.split('\n')).toEqual([
      'You weakened 3 tiles of other runners.',
      'You cleared 3 tiles from 2 runners. Nobody owns them now.',
      '+10 coins from a bounty.',
      'Night run: your new tiles start 2 levels higher.',
    ]);
  });

  it('leaves the bounty out when nothing was earned', () => {
    expect(territoryResultMessage(result({ claimed_hex_count: 2, bounty_earned: 0 }), false)?.message).toBe('');
  });

  it('warns about a used-up ghost run only when one was asked for and refused', () => {
    const message = (ghostActive: boolean, requested: boolean) =>
      territoryResultMessage(result({ claimed_hex_count: 2, ghost_active: ghostActive }), requested)?.message;
    expect(message(false, true)).toContain('already used today’s ghost run');
    expect(message(false, false)).toBe('');
    expect(message(true, true)).toBe('');
  });

  it('explains the reasons a runner can do something about', () => {
    expect(territoryResultMessage(result({ success: false, reason: 'daily_limit_reached' }), false)?.title).toBe('No competitive runs left');
    expect(territoryResultMessage(result({ success: false, reason: 'too_few_points' }), false)?.title).toBe('This run can’t take tiles');
  });

  it('says nothing for internal checks and for reasons the watch popup explains itself', () => {
    for (const reason of ['already_claimed', 'run_not_found', 'not_owner', 'too_old', undefined] as const) {
      expect(territoryResultMessage(result({ success: false, reason }), false)).toBeNull();
    }
  });
});

describe('groupLevelDrops', () => {
  it('turns the level each tile is at now into the drop the run caused, strongest first', () => {
    expect(groupLevelDrops([1, 4, 1, 4, 4])).toEqual([
      { from: 5, to: 4, tiles: 3 },
      { from: 2, to: 1, tiles: 2 },
    ]);
  });

  it('is empty when nothing was weakened', () => {
    expect(groupLevelDrops([])).toEqual([]);
  });
});
