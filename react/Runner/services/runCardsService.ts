import { supabase, type ReactionKind, type RunCard } from './supabase';

/**
 * What the feed shows for each run, by run id. The server only answers for your
 * own runs and for posted ones, and hides both ends of other people's routes
 * (migrations/045_private_emails_and_routes.sql).
 */
export async function getRunCards(runIds: string[]): Promise<Record<string, RunCard>> {
  if (runIds.length === 0) return {};
  const { data, error } = await supabase.rpc('get_run_cards', { p_run_ids: runIds });
  if (error) {
    console.warn('getRunCards error:', error.message);
    return {};
  }
  return Object.fromEntries(
    (data ?? []).map((row: any): [string, RunCard] => [
      row.run_id,
      {
        route: row.route,
        center: row.center,
        tiles: row.tiles ?? [],
        captured: row.captured_count,
        weakened: row.weakened_count,
        cleared: row.cleared_count,
        rankRuns: row.rank_runs,
        groupName: row.group_name,
        run: {
          distance_km: row.distance_km,
          duration: row.duration,
          pace: row.pace,
          run_date: row.run_date,
          run_time: row.run_time,
          trail_color: row.trail_color,
        },
      },
    ]),
  );
}

export interface PostReactions {
  /** Null while the server only knows plain likes; those all count as 'fire'. */
  counts: Partial<Record<ReactionKind, number>> | null;
  mine: ReactionKind | null;
  total: number;
}

/** The post's reactions after the current user taps `kind`: tapping your own takes it back, another one replaces it. */
export function applyReaction(before: PostReactions, kind: ReactionKind): PostReactions {
  const next = before.mine === kind ? null : kind;
  const counts = before.counts && { ...before.counts };
  if (counts && before.mine) counts[before.mine] = Math.max(0, (counts[before.mine] ?? 0) - 1);
  if (counts && next) counts[next] = (counts[next] ?? 0) + 1;
  return { counts, mine: next, total: Math.max(0, before.total + (next ? 1 : 0) - (before.mine ? 1 : 0)) };
}
