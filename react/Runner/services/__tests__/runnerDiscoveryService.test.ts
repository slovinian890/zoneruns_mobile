import { pickSuggestedRunners, type RecentRunRow } from '../runnerDiscoveryService';

// authService builds an OAuth redirect URI at import time, which needs the app manifest.
jest.mock('../authService', () => ({ getCurrentUser: jest.fn() }));

const run = (userId: string, createdAt: string, startedAt: string | null = null): RecentRunRow => ({
  user_id: userId,
  created_at: createdAt,
  started_at: startedAt,
  profiles: { id: userId, username: userId, display_name: null, avatar_url: null },
});

describe('pickSuggestedRunners', () => {
  it('lists each runner once, most recently active first', () => {
    const picked = pickSuggestedRunners(
      [run('a', '2026-12-20T10:00:00Z'), run('b', '2026-12-22T10:00:00Z'), run('a', '2026-12-21T10:00:00Z')],
      new Set()
    );
    expect(picked.map((r) => [r.id, r.lastRunAt])).toEqual([
      ['b', '2026-12-22T10:00:00Z'],
      ['a', '2026-12-21T10:00:00Z'],
    ]);
  });

  it('goes by when an imported run happened, not when it was imported', () => {
    const [first, second] = pickSuggestedRunners(
      [run('imported', '2026-12-22T10:00:00Z', '2026-12-10T10:00:00Z'), run('b', '2026-12-21T10:00:00Z')],
      new Set()
    );
    expect(first.id).toBe('b');
    expect(second.lastRunAt).toBe('2026-12-10T10:00:00Z');
  });

  it('skips people already followed and runs without a profile', () => {
    const orphan = { ...run('c', '2026-12-22T10:00:00Z'), profiles: null };
    expect(pickSuggestedRunners([run('a', '2026-12-20T10:00:00Z'), orphan], new Set(['a']))).toEqual([]);
  });

  it('suggests at most ten people', () => {
    const runs = Array.from({ length: 15 }, (_, i) => run(`u${i}`, '2026-12-20T10:00:00Z'));
    expect(pickSuggestedRunners(runs, new Set())).toHaveLength(10);
  });
});
