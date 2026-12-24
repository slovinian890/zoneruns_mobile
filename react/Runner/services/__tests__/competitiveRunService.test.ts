import {
  competitiveFailureMessage,
  competitiveHint,
  hasCompetitiveRunLeft,
  isCompetitiveRun,
  isWithinCompetitiveWindow,
  makeRunCompetitive,
} from '../competitiveRunService';
import { localDateYmd } from '../runsService';
import { supabase, type Run } from '../supabase';

jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
jest.mock('../notificationsService', () => ({ getPlaceLabel: jest.fn(), notifyAttackVictims: jest.fn() }));
jest.mock('../authService', () => ({ getCurrentUser: jest.fn() }));
jest.mock('../offlineQueue', () => ({ offlineQueue: { registerHandler: jest.fn(), enqueue: jest.fn() } }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

const free = (used: number) => ({ unlimited: false, dailyLimit: 2, used });
const premium = { unlimited: true, dailyLimit: 2, used: 9 };

describe('hasCompetitiveRunLeft', () => {
  it('stops a free runner after the second run of the day', () => {
    expect([0, 1, 2, 3].map((used) => hasCompetitiveRunLeft(free(used)))).toEqual([true, true, false, false]);
  });

  it('never stops a Premium runner', () => {
    expect(hasCompetitiveRunLeft(premium)).toBe(true);
  });
});

describe('isWithinCompetitiveWindow', () => {
  const now = Date.parse('2026-12-22T12:00:00Z');
  const run = (started_at: string | null, created_at = '2026-12-22T11:00:00Z') => ({ started_at, created_at });

  it('is open just under 24 hours and closed at 24', () => {
    expect(isWithinCompetitiveWindow(run('2026-12-21T12:00:01Z'), now)).toBe(true);
    expect(isWithinCompetitiveWindow(run('2026-12-21T12:00:00Z'), now)).toBe(false);
  });

  it('goes by when the run happened, not when it synced', () => {
    expect(isWithinCompetitiveWindow(run('2026-12-20T12:00:00Z'), now)).toBe(false);
  });

  it('falls back to the save time for older runs without a start time', () => {
    expect(isWithinCompetitiveWindow(run(null), now)).toBe(true);
  });
});

describe('isCompetitiveRun', () => {
  it('needs a claim row, and copes with cached runs that never fetched them', () => {
    expect(isCompetitiveRun({ territory_claims: [{ id: 'a' }] })).toBe(true);
    expect(isCompetitiveRun({ territory_claims: [] })).toBe(false);
    expect(isCompetitiveRun({})).toBe(false);
  });
});

describe('competitiveHint', () => {
  it('counts down what is left today', () => {
    expect(competitiveHint(free(0), true)).toContain('2 of 2 left today');
    expect(competitiveHint(free(1), true)).toContain('1 of 2 left today');
  });

  it('says when the limit resets', () => {
    expect(competitiveHint(free(2), true)).toBe("You've used your 2 competitive runs today. Resets at 00:00.");
  });

  it("doesn't promise a reset for yesterday's run, whose day is over", () => {
    expect(competitiveHint(free(2), false)).toBe('You used your 2 competitive runs that day.');
    expect(competitiveHint(free(1), false)).toContain('1 of 2 left for that day');
  });

  it('names the group the run also counts for', () => {
    expect(competitiveHint(free(0), true, 'Night Owls')).toContain('Takes the tiles you ran through for you and Night Owls.');
    expect(competitiveHint(free(0), true, null)).toContain('Takes the tiles you ran through.');
  });

  it('shows no count for Premium or before the count has loaded', () => {
    expect(competitiveHint(premium, true)).toContain('Unlimited with Premium');
    expect(competitiveHint(null, true)).not.toMatch(/left/);
  });
});

describe('competitiveFailureMessage', () => {
  it('explains each server reason, and blames the connection only when there is none', () => {
    const text = (reason?: 'too_old' | 'speed' | 'duplicate' | 'daily_limit_reached') =>
      competitiveFailureMessage({ success: false, reason }).message;
    expect(text('too_old')).toContain('24 hours');
    expect(text('speed')).toContain('faster than running');
    expect(text('duplicate')).toContain('same run');
    expect(text('daily_limit_reached')).toContain('00:00');
    expect(text()).toContain('connection');
  });
});

describe('localDateYmd', () => {
  it("uses the phone's own day just after midnight", () => {
    expect(localDateYmd(new Date(2026, 0, 5, 0, 30))).toBe('2026-01-05');
    expect(localDateYmd(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });
});

describe('makeRunCompetitive', () => {
  const run = { id: 'run-1', user_id: 'me', route_data: null } as Run;
  const claimReturns = (data: object) => (supabase.rpc as jest.Mock).mockResolvedValue({ data, error: null });
  const tilesReturn = (response: object) => {
    const neq = jest.fn().mockResolvedValue(response);
    const eq = jest.fn(() => ({ neq }));
    (supabase.from as jest.Mock).mockReturnValue({ select: () => ({ eq }) });
    return { eq, neq };
  };

  beforeEach(() => jest.clearAllMocks());

  it('adds the levels of the weakened tiles, leaving out the runner\'s own', async () => {
    claimReturns({ success: true, claimed_hex_count: 2, weakened_count: 3 });
    const { eq, neq } = tilesReturn({ data: [{ level: 4 }, { level: 4 }, { level: 1 }], error: null });

    expect((await makeRunCompetitive(run)).weakened_levels).toEqual([
      { from: 5, to: 4, tiles: 2 },
      { from: 2, to: 1, tiles: 1 },
    ]);
    expect(eq).toHaveBeenCalledWith('run_id', 'run-1');
    expect(neq).toHaveBeenCalledWith('user_id', 'me');
  });

  it('still reports the capture when the levels can\'t be read', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    claimReturns({ success: true, claimed_hex_count: 2, weakened_count: 3 });
    tilesReturn({ data: null, error: { message: 'offline' } });

    expect(await makeRunCompetitive(run)).toMatchObject({ success: true, weakened_count: 3, weakened_levels: undefined });
  });

  it('asks for no levels when nothing was weakened', async () => {
    claimReturns({ success: true, claimed_hex_count: 2, weakened_count: 0 });
    await makeRunCompetitive(run);
    expect(supabase.from).not.toHaveBeenCalled();
  });
});
