/**
 * The four boards: runners or groups, all time or this week, counted in tiles.
 * All time is the land someone holds now. The week is what they won minus what
 * they lost in the last 7 days, so newcomers can top it too.
 */
import { supabase } from './supabase';
import { tilesFromArea } from './tiles';

export interface TileBoardEntry {
  id: string;
  name: string;
  /** Runners only. */
  username: string | null;
  avatarUrl: string | null;
  /** Groups only. */
  color: string | null;
  memberCount: number | null;
  tiles: number;
  rank: number;
}

interface TileBoardOptions {
  of: 'runners' | 'groups';
  period: 'all-time' | 'week';
  limit?: number;
}

/** PostgREST's answer when a function doesn't exist. */
const NO_SUCH_FUNCTION = 'PGRST202';

/**
 * The older functions, which count in m². They step in until the server has
 * get_tile_board (supabase/migrations/048_tiles_everywhere.sql).
 */
const AREA_BOARDS = {
  runners: { 'all-time': 'get_territory_leaderboard', week: 'get_weekly_leaderboard' },
  groups: { 'all-time': 'get_group_leaderboard', week: 'get_weekly_group_leaderboard' },
} as const;

let hasTileBoard = true;

async function loadAreaBoard({ of, period, limit }: TileBoardOptions): Promise<TileBoardEntry[]> {
  const { data, error } = await supabase.rpc(AREA_BOARDS[of][period], { p_limit: limit });
  if (error) throw error;
  return ((data ?? []) as any[]).map((row) => ({
    id: row.user_id ?? row.group_id,
    name: row.name || row.display_name || row.username,
    username: row.username ?? null,
    avatarUrl: row.avatar_url ?? null,
    color: row.color ?? null,
    memberCount: row.member_count ?? null,
    tiles: tilesFromArea(Number(row.net_m2 ?? row.area_m2 ?? row.total_area_m2) || 0),
    rank: Number(row.rank),
  }));
}

async function loadTileBoard({ of, period, limit }: TileBoardOptions): Promise<TileBoardEntry[] | null> {
  const { data, error } = await supabase.rpc('get_tile_board', {
    p_groups: of === 'groups',
    p_week: period === 'week',
    p_limit: limit,
  });
  if (error?.code === NO_SUCH_FUNCTION) return null;
  if (error) throw error;
  return ((data ?? []) as any[]).map((row) => ({
    id: row.id,
    name: row.name,
    username: row.username,
    avatarUrl: row.avatar_url,
    color: row.color,
    memberCount: row.member_count,
    tiles: row.tiles,
    rank: Number(row.rank),
  }));
}

/** Best first. Null when it couldn't be loaded. */
export async function getTileBoard({ limit = 50, ...options }: TileBoardOptions): Promise<TileBoardEntry[] | null> {
  try {
    const board = hasTileBoard ? await loadTileBoard({ ...options, limit }) : null;
    if (board) return board;
    hasTileBoard = false;
    return await loadAreaBoard({ ...options, limit });
  } catch (error) {
    console.warn('getTileBoard error:', (error as Error).message);
    return null;
  }
}

/** "1st", "2nd", "13th" */
export function formatPlace(rank: number): string {
  const isTeen = rank % 100 >= 11 && rank % 100 <= 13;
  return `${rank}${(!isTeen && ['th', 'st', 'nd', 'rd'][rank % 10]) || 'th'}`;
}
