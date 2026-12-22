/**
 * The feed's "Welcome to ZoneRuns" checklist, so a new account doesn't open
 * on a blank page. It stays until the user has run and followed someone, or
 * hides it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getCurrentUser } from './authService';
import { supabase } from './supabase';

const DISMISSED_PREFIX = '@runner:getting_started_dismissed:';

export interface GettingStartedSteps {
  hasRun: boolean;
  hasFollowed: boolean;
  hasGroup: boolean;
}

/** The checklist's progress, or null when it shouldn't be shown. Never throws. */
export async function getGettingStarted(): Promise<GettingStartedSteps | null> {
  try {
    const user = await getCurrentUser();
    if (!user) return null;
    if (await AsyncStorage.getItem(DISMISSED_PREFIX + user.id)) return null;

    const [runs, following, groups] = await Promise.all([
      supabase.from('runs').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
      supabase.from('followers').select('id', { count: 'exact', head: true }).eq('follower_id', user.id),
      supabase.from('group_members').select('group_id', { count: 'exact', head: true }).eq('user_id', user.id),
    ]);

    // If a check fails, treat the step as done rather than nag about it.
    const steps: GettingStartedSteps = {
      hasRun: !!runs.error || (runs.count ?? 0) > 0,
      hasFollowed: !!following.error || (following.count ?? 0) > 0,
      hasGroup: !!groups.error || (groups.count ?? 0) > 0,
    };
    return steps.hasRun && steps.hasFollowed ? null : steps;
  } catch (error) {
    console.warn('getGettingStarted error:', error);
    return null;
  }
}

export async function dismissGettingStarted(userId: string): Promise<void> {
  try {
    await AsyncStorage.setItem(DISMISSED_PREFIX + userId, '1');
  } catch {
    // best-effort — worst case the checklist comes back next time
  }
}
