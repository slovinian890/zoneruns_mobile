import { groupLevelDrops, territoryResultMessage } from '../territoryService';
import type { ClaimTerritoryResult } from '../supabase';

function result(overrides: Partial<ClaimTerritoryResult> = {}): ClaimTerritoryResult {
  return { success: true, ...overrides };
}

describe('territoryResultMessage', () => {
  it('returns null for a path-mode claim that added zero new hexes', () => {
    expect(territoryResultMessage(result({ claim_mode: 'path', claimed_hex_count: 0 }), false)).toBeNull();
  });

  it('reports a path-mode claim with hexes gained', () => {
    const r = territoryResultMessage(result({ claim_mode: 'path', claimed_hex_count: 4 }), false);
    expect(r?.title).toBe('Territory claimed! 🏴');
    expect(r?.message).toBe('Claimed 4 zones along your path!');
  });

  it('singularizes "zone" for exactly one path-mode hex', () => {
    const r = territoryResultMessage(result({ claim_mode: 'path', claimed_hex_count: 1 }), false);
    expect(r?.message).toContain('1 zone ');
    expect(r?.message).not.toContain('1 zones');
  });

  it('appends the night-bonus line for a path-mode claim', () => {
    const r = territoryResultMessage(result({ claim_mode: 'path', claimed_hex_count: 2, night_bonus: true }), false);
    expect(r?.message).toContain('🌙 Night run bonus — captured at +2 levels!');
  });

  // 031_path_mode_contests_enemy_hexes.sql: a path claim can now weaken or
  // neutralize an enemy hex it crosses, not just a closed loop — the message
  // must surface that instead of going silent just because no new ground
  // was gained.
  it('reports a path-mode claim that only weakened an enemy hex (no new ground gained)', () => {
    const r = territoryResultMessage(result({ claim_mode: 'path', claimed_hex_count: 0, weakened_count: 1 }), false);
    expect(r).not.toBeNull();
    expect(r?.message).toBe('⚔️ Weakened 1 enemy zone!');
  });

  it('pluralizes "enemy zones" for a path-mode claim that weakened more than one', () => {
    const r = territoryResultMessage(result({ claim_mode: 'path', claimed_hex_count: 0, weakened_count: 3 }), false);
    expect(r?.message).toContain('⚔️ Weakened 3 enemy zones!');
  });

  it('reports a path-mode claim that neutralized an enemy hex down to unclaimed', () => {
    const r = territoryResultMessage(
      result({ claim_mode: 'path', claimed_hex_count: 0, stolen: [{ user_id: 'victim-1', area_m2: 150, zones_lost: 1 }] }),
      false,
    );
    expect(r?.message).toBe('💥 Cleared 1 zone from an opponent — now unclaimed.');
  });

  it('combines gained, weakened, and bounty lines on a single path-mode claim', () => {
    const r = territoryResultMessage(
      result({ claim_mode: 'path', claimed_hex_count: 2, weakened_count: 1, bounty_earned: 10 }),
      false,
    );
    expect(r?.message).toBe('Claimed 2 zones along your path!\n⚔️ Weakened 1 enemy zone!\n+10 bounty coins for hexes cleared! 🎯');
  });

  it('reports a plain loop claim with no stolen territory', () => {
    const r = territoryResultMessage(result({ claimed_area_m2: 450 }), false);
    expect(r?.message).toBe('Claimed 450 m² of territory!');
  });

  it('counts the zones captured and weakened by a loop claim', () => {
    const r = territoryResultMessage(result({ claimed_area_m2: 450, claimed_hex_count: 3, weakened_count: 2 }), false);
    expect(r?.message).toBe('Claimed 450 m² of territory (3 zones)!\n⚔️ Weakened 2 enemy zones!');
  });

  it('describes territory stolen from a single opponent', () => {
    const r = territoryResultMessage(
      result({ claimed_area_m2: 900, stolen: [{ user_id: 'victim-1', area_m2: 300, zones_lost: 2 }] }),
      false,
    );
    expect(r?.message).toBe('Claimed 900 m² of territory!\n💥 Cleared 300 m² (2 zones) from an opponent — now unclaimed.');
  });

  it('describes territory stolen from multiple opponents', () => {
    const r = territoryResultMessage(
      result({
        claimed_area_m2: 900,
        stolen: [
          { user_id: 'victim-1', area_m2: 300, zones_lost: 2 },
          { user_id: 'victim-2', area_m2: 150, zones_lost: 1 },
        ],
      }),
      false,
    );
    expect(r?.message).toContain('💥 Cleared 450 m² (3 zones) from 2 opponents — now unclaimed.');
  });

  it('appends the bounty-earned line when present', () => {
    const r = territoryResultMessage(result({ claimed_area_m2: 300, bounty_earned: 25 }), false);
    expect(r?.message).toContain('+25 bounty coins for hexes cleared! 🎯');
  });

  it('omits the bounty line when bounty_earned is 0 or absent', () => {
    expect(territoryResultMessage(result({ claimed_area_m2: 300, bounty_earned: 0 }), false)?.message).not.toContain('bounty coins');
    expect(territoryResultMessage(result({ claimed_area_m2: 300 }), false)?.message).not.toContain('bounty coins');
  });

  it('appends the night-bonus line for a loop claim', () => {
    const r = territoryResultMessage(result({ claimed_area_m2: 300, night_bonus: true }), false);
    expect(r?.message).toContain('🌙 Night run bonus — new cells captured at +2 levels!');
  });

  it('warns that an already-used ghost run was visible, only when ghost was requested but not active', () => {
    const r = territoryResultMessage(result({ claimed_area_m2: 300, ghost_active: false }), true);
    expect(r?.message).toContain('Ghost run was already used today');
  });

  it('does not warn about ghost visibility when ghost was not requested', () => {
    const r = territoryResultMessage(result({ claimed_area_m2: 300, ghost_active: false }), false);
    expect(r?.message).not.toContain('Ghost run was already used today');
  });

  it('does not warn about ghost visibility when the ghost run was actually active', () => {
    const r = territoryResultMessage(result({ claimed_area_m2: 300, ghost_active: true }), true);
    expect(r?.message).not.toContain('Ghost run was already used today');
  });

  it('reports the daily-limit-reached reason', () => {
    const r = territoryResultMessage(result({ success: false, reason: 'daily_limit_reached' }), false);
    expect(r?.title).toBe('No competitive runs left');
  });

  it('reports the too-few-points reason', () => {
    const r = territoryResultMessage(result({ success: false, reason: 'too_few_points' }), false);
    expect(r?.title).toBe("Couldn't claim that run");
  });

  it('returns null for internal-guard reasons that should never surface to the user', () => {
    expect(territoryResultMessage(result({ success: false, reason: 'already_claimed' }), false)).toBeNull();
    expect(territoryResultMessage(result({ success: false, reason: 'run_not_found' }), false)).toBeNull();
    expect(territoryResultMessage(result({ success: false, reason: 'not_owner' }), false)).toBeNull();
    expect(territoryResultMessage(result({ success: false }), false)).toBeNull();
  });

  it('returns null for the newer imported-run-only reasons (handled by the review popup itself before Post)', () => {
    expect(territoryResultMessage(result({ success: false, reason: 'too_old' }), false)).toBeNull();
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
