/**
 * The Social tab's "Runners to follow" and "This week" cards.
 *
 * Everything here is real. Suggestions are people who have actually recorded
 * a run, which also keeps the seeded demo profiles (no runs) out of it.
 */
import { getCurrentUser } from './authService';
import { getTileBoard, type TileBoardEntry } from './leaderboardService';
import { supabase } from './supabase';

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

export interface RunnerDiscovery {
  suggestedRunners: SuggestedRunner[];
  topRunnersPeriod: 'week' | 'all-time';
  topRunners: TileBoardEntry[];
}

const NOTHING_TO_SHOW: RunnerDiscovery = { suggestedRunners: [], topRunnersPeriod: 'week', topRunners: [] };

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
  const weekly = await getTileBoard({ of: 'runners', period: 'week', limit: TOP_RUNNERS_SHOWN });
  const winners = (weekly ?? []).filter(({ tiles }) => tiles > 0);
  if (winners.length > 0) return { topRunnersPeriod: 'week', topRunners: winners };
  const allTime = await getTileBoard({ of: 'runners', period: 'all-time', limit: TOP_RUNNERS_SHOWN });
  return { topRunnersPeriod: 'all-time', topRunners: allTime ?? [] };
}

/** People who ran lately and aren't followed yet. The server leaves out blocked people and ghost runs. */
async function loadSuggestedRunners(): Promise<SuggestedRunner[]> {
  const { data, error } = await supabase.rpc('get_runners_to_follow', { p_limit: MAX_SUGGESTIONS });
  if (error) {
    console.warn('getRunnersToFollow error:', error.message);
    return [];
  }
  return ((data ?? []) as (RunnerSummary & { last_run_at: string })[]).map(({ last_run_at, ...runner }) => ({
    ...runner,
    lastRunAt: last_run_at,
  }));
}

/** Never throws: whatever fails to load is simply left out. */
export async function getRunnerDiscovery(): Promise<RunnerDiscovery> {
  try {
    const user = await getCurrentUser();
    if (!user) return NOTHING_TO_SHOW;

    const [suggestedRunners, top] = await Promise.all([loadSuggestedRunners(), loadTopRunners()]);
    const blocked = await findBlocked(top.topRunners.map((r) => r.id).filter((id) => id !== user.id));

    return {
      suggestedRunners,
      topRunnersPeriod: top.topRunnersPeriod,
      topRunners: top.topRunners.filter((r) => !blocked.has(r.id)),
    };
  } catch (error) {
    console.warn('getRunnerDiscovery error:', error);
    return NOTHING_TO_SHOW;
  }
}
