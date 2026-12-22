/**
 * The Social tab's "Runners to follow" and "Top runners" cards.
 *
 * Everything here is real. Suggestions are people who have actually recorded
 * a run, which also keeps the seeded demo profiles (no runs) out of it.
 */
import { getCurrentUser } from './authService';
import { formatNetArea, getTerritoryLeaderboard, getWeeklyLeaderboard } from './leaderboardService';
import { supabase } from './supabase';
import { formatArea } from './territoryService';

/** Enough recent runs to find a handful of different people in. */
const RECENT_RUNS_SCANNED = 200;
const MAX_SUGGESTIONS = 10;
const TOP_RUNNERS_SHOWN = 3;

export interface RunnerSummary {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
}

export interface SuggestedRunner extends RunnerSummary {
  lastRunAt: string;
}

export interface TopRunner extends RunnerSummary {
  rank: number;
  /** Already formatted, e.g. "+7,008 m²" for the week or "7,008 m²" all-time. */
  area: string;
}

export interface RunnerDiscovery {
  suggestedRunners: SuggestedRunner[];
  topRunnersPeriod: 'week' | 'all-time';
  topRunners: TopRunner[];
}

export interface RecentRunRow {
  user_id: string;
  created_at: string;
  started_at: string | null;
  profiles: RunnerSummary | null;
}

const NOTHING_TO_SHOW: RunnerDiscovery = { suggestedRunners: [], topRunnersPeriod: 'week', topRunners: [] };

/** One entry per runner, most recently active first, minus `excludedIds`. */
export function pickSuggestedRunners(runs: RecentRunRow[], excludedIds: Set<string>): SuggestedRunner[] {
  const byRunner = new Map<string, SuggestedRunner>();
  for (const run of runs) {
    if (!run.profiles || excludedIds.has(run.user_id)) continue;
    // An imported watch run can be saved days after it happened.
    const ranAt = run.started_at ?? run.created_at;
    const known = byRunner.get(run.user_id);
    if (!known || Date.parse(ranAt) > Date.parse(known.lastRunAt)) {
      byRunner.set(run.user_id, { ...run.profiles, lastRunAt: ranAt });
    }
  }
  return [...byRunner.values()]
    .sort((a, b) => Date.parse(b.lastRunAt) - Date.parse(a.lastRunAt))
    .slice(0, MAX_SUGGESTIONS);
}

/** The subset of `ids` with a block in either direction. A failed check counts as blocked. */
async function findBlocked(ids: string[]): Promise<Set<string>> {
  const checks = await Promise.all(
    ids.map(async (id) => {
      const { data, error } = await supabase.rpc('is_blocked_with', { other: id });
      return { id, blocked: !!error || data === true };
    })
  );
  return new Set(checks.filter((c) => c.blocked).map((c) => c.id));
}

async function loadTopRunners(): Promise<Pick<RunnerDiscovery, 'topRunnersPeriod' | 'topRunners'>> {
  const weekly = (await getWeeklyLeaderboard(TOP_RUNNERS_SHOWN)).filter((e) => e.net_m2 > 0);
  if (weekly.length > 0) {
    return {
      topRunnersPeriod: 'week',
      topRunners: weekly.map((e) => ({ ...e, id: e.user_id, area: formatNetArea(e.net_m2) })),
    };
  }
  const allTime = await getTerritoryLeaderboard(TOP_RUNNERS_SHOWN);
  return {
    topRunnersPeriod: 'all-time',
    topRunners: allTime.map((e) => ({ ...e, id: e.user_id, area: formatArea(e.area_m2) })),
  };
}

/** Never throws: whatever fails to load is simply left out. */
export async function getRunnerDiscovery(): Promise<RunnerDiscovery> {
  try {
    const user = await getCurrentUser();
    if (!user) return NOTHING_TO_SHOW;

    const [following, recentRuns, top] = await Promise.all([
      supabase.from('followers').select('following_id').eq('follower_id', user.id),
      supabase
        .from('runs')
        .select('user_id, created_at, started_at, profiles:user_id (id, username, display_name, avatar_url)')
        .neq('user_id', user.id)
        // A ghost run is meant to go unnoticed — "ran 2h ago" would give it away.
        .eq('is_ghost', false)
        .order('created_at', { ascending: false })
        .limit(RECENT_RUNS_SCANNED),
      loadTopRunners(),
    ]);

    // Without the follow list we can't tell who is already followed.
    const candidates = following.error
      ? []
      : pickSuggestedRunners(
          (recentRuns.data ?? []) as unknown as RecentRunRow[],
          new Set((following.data ?? []).map((f) => f.following_id as string))
        );
    const otherIds = [...candidates, ...top.topRunners].map((r) => r.id).filter((id) => id !== user.id);
    const blocked = await findBlocked([...new Set(otherIds)]);

    return {
      suggestedRunners: candidates.filter((r) => !blocked.has(r.id)),
      topRunnersPeriod: top.topRunnersPeriod,
      topRunners: top.topRunners.filter((r) => !blocked.has(r.id)),
    };
  } catch (error) {
    console.warn('getRunnerDiscovery error:', error);
    return NOTHING_TO_SHOW;
  }
}
