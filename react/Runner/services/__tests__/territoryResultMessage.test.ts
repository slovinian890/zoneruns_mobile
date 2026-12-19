import { territoryResultMessage } from '../territoryService';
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

  it('reports a plain loop claim with no stolen territory', () => {
    const r = territoryResultMessage(result({ claimed_area_m2: 450 }), false);
    expect(r?.message).toBe('Claimed 450 m² of territory!');
  });

  it('describes territory stolen from a single opponent', () => {
    const r = territoryResultMessage(
      result({ claimed_area_m2: 900, stolen: [{ user_id: 'victim-1', area_m2: 300, zones_lost: 2 }] }),
      false,
    );
    expect(r?.message).toContain('Of that, 300 m² (2 zones) cleared from an opponent — now unclaimed.');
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
    expect(r?.message).toContain('cleared from 2 opponents — now unclaimed.');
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
    expect(r?.title).toBe('You already claimed territory today');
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
