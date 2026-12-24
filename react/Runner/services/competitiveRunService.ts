/**
 * Competitive runs: a run captures territory only when its runner switches
 * it to "Competitive", in the finish-run popup or later on the run's own
 * screen. The server owns every rule (supabase/migrations/035_competitive_runs.sql);
 * this file asks it and words the answer.
 */

import { supabase, ClaimTerritoryResult, Run } from './supabase';
import { claimTerritoryFromRun, getWeakenedLevels, territoryResultMessage } from './territoryService';
import { getPlaceLabel, notifyAttackVictims } from './notificationsService';

/** How long after a run it can still be switched on. Same as claim_territory_from_run's limit. */
export const COMPETITIVE_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface CompetitiveAllowance {
  /** Premium: no daily limit. */
  unlimited: boolean;
  dailyLimit: number;
  used: number;
}

export function isCompetitiveRun(run: Pick<Run, 'territory_claims'>): boolean {
  return (run.territory_claims?.length ?? 0) > 0;
}

export function isWithinCompetitiveWindow(run: Pick<Run, 'started_at' | 'created_at'>, now = Date.now()): boolean {
  return now - new Date(run.started_at ?? run.created_at).getTime() < COMPETITIVE_WINDOW_MS;
}

export function hasCompetitiveRunLeft(allowance: CompetitiveAllowance): boolean {
  return allowance.unlimited || allowance.used < allowance.dailyLimit;
}

/** The signed-in runner's allowance for one local calendar day. Null when it couldn't be fetched. */
export async function getCompetitiveAllowance(localDateYmd: string): Promise<CompetitiveAllowance | null> {
  try {
    const { data, error } = await supabase.rpc('get_competitive_allowance', { p_date: localDateYmd }).single<{
      unlimited: boolean;
      daily_limit: number;
      used: number;
    }>();
    if (error) {
      console.warn('getCompetitiveAllowance error:', error.message);
      return null;
    }
    return { unlimited: data.unlimited, dailyLimit: data.daily_limit, used: data.used };
  } catch (e) {
    console.warn('getCompetitiveAllowance exception:', e);
    return null;
  }
}

/** Captures the run's territory and alerts anyone who lost zones to it. */
export async function makeRunCompetitive(run: Run): Promise<ClaimTerritoryResult> {
  const start = run.route_data?.startLocation ?? run.route_data?.coordinates[0] ?? null;
  const result = await claimTerritoryFromRun(run.id, await getPlaceLabel(start));

  // The victims' in-app alert already exists in the database; this only adds the push.
  if (result.success && (result.stolen?.length ?? 0) > 0) {
    void notifyAttackVictims(run.id);
  }
  if (result.success && result.weakened_count) {
    return { ...result, weakened_levels: await getWeakenedLevels(run.id, run.user_id) };
  }
  return result;
}

/**
 * The line under the toggle. `isToday` is false for a run from yesterday that is still inside the 24 hours.
 * `groupName` is the group the runner is running for, null when solo.
 */
export function competitiveHint(
  allowance: CompetitiveAllowance | null,
  isToday: boolean,
  groupName: string | null = null,
): string {
  const effect = `Takes the tiles you ran through${groupName ? ` for you and ${groupName}` : ''}. Can’t be undone.`;
  if (!allowance) return effect;
  if (allowance.unlimited) return `${effect} Unlimited with Premium.`;

  const left = Math.max(0, allowance.dailyLimit - allowance.used);
  if (left === 0) {
    return isToday
      ? `You've used your ${allowance.dailyLimit} competitive runs today. Resets at 00:00.`
      : `You used your ${allowance.dailyLimit} competitive runs that day.`;
  }
  return `${effect} ${left} of ${allowance.dailyLimit} left ${isToday ? 'today' : 'for that day'}.`;
}

/** Why the switch went back to off. */
export function competitiveFailureMessage(result: ClaimTerritoryResult): { title: string; message: string } {
  const known = territoryResultMessage(result, false);
  if (known) return known;

  const title = "This run can't be competitive";
  switch (result.reason) {
    case 'too_old':
      return { title, message: 'Only runs from the last 24 hours can be switched on.' };
    case 'duplicate':
      return { title, message: 'It looks like the same run as another one in your history.' };
    case 'speed':
      return { title, message: 'Part of the route looked faster than running speed.' };
    default:
      return { title: "That didn't work", message: 'Check your connection and try again.' };
  }
}
