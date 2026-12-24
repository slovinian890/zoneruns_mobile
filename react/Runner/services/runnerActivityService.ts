import { describeDay } from './runProgress';
import { supabase } from './supabase';
import { formatTiles } from './tiles';

/** What a runner on one of your lists did lately. Every part can be missing. */
export interface RunnerActivity {
  /** YYYY-MM-DD */
  ranOn: string | null;
  ranKm: number | null;
  tookOn: string | null;
  tookTiles: number | null;
  groupName: string | null;
}

/** Older news than this isn't news. */
const RECENT_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** By user id. Empty while the server doesn't have the function (supabase/migrations/048_tiles_everywhere.sql). */
export async function getRunnerActivity(userIds: string[]): Promise<Map<string, RunnerActivity>> {
  if (userIds.length === 0) return new Map();
  const { data, error } = await supabase.rpc('get_runner_activity', { p_user_ids: userIds });
  if (error) return new Map();
  return new Map(
    ((data ?? []) as any[]).map((row): [string, RunnerActivity] => [
      row.user_id,
      {
        ranOn: row.ran_on,
        ranKm: row.ran_km === null ? null : Number(row.ran_km),
        tookOn: row.took_on,
        tookTiles: row.took_tiles,
        groupName: row.group_name,
      },
    ]),
  );
}

/** "today", "yesterday", "on Monday", "on Dec 9", or null when it's too long ago. */
function describeRecentDay(date: string | null, today: string): string | null {
  if (!date) return null;
  const daysAgo = Math.round((Date.parse(today) - Date.parse(date)) / DAY_MS);
  if (daysAgo > RECENT_DAYS) return null;
  if (daysAgo <= 0) return 'today';
  if (daysAgo === 1) return 'yesterday';
  if (daysAgo < 7) return `on ${new Date(date).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}`;
  return `on ${describeDay(date).split(', ')[1]}`;
}

/** "Ran 6.4 km today", "Took 12 tiles on Monday", "In Night Owls". Null when there's nothing to say. */
export function describeActivity(activity: RunnerActivity | undefined, today: string): string | null {
  if (!activity) return null;
  const { ranOn, ranKm, tookOn, tookTiles, groupName } = activity;
  const ranDay = describeRecentDay(ranOn, today);
  const tookDay = describeRecentDay(tookOn, today);
  if (tookDay && tookTiles && (tookOn ?? '') >= (ranOn ?? '')) return `Took ${formatTiles(tookTiles)} ${tookDay}`;
  if (ranDay && ranKm) return `Ran ${Number(ranKm.toFixed(1))} km ${ranDay}`;
  return groupName ? `In ${groupName}` : null;
}
