/** The runner's runs and stats as the phone remembers them, so a screen can show them before the server answers. */
import { getCurrentUser } from '@/services/authService';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import { getStreak, getWeekKm, type RunSummary, type Streak } from '@/services/runProgress';
import type { UserStats } from '@/services/supabase';

export interface MyProgress {
  userId: string;
  /** Newest first. */
  runs: RunSummary[];
  stats: UserStats;
}

export interface MyWeek {
  km: number;
  /** 0 when no goal is set. */
  goalKm: number;
  streak: Streak;
}

const CACHE_KEY = 'my_progress';

export async function getCachedProgress(): Promise<MyProgress | null> {
  const [cached, user] = await Promise.all([getCachedJSON<MyProgress>(CACHE_KEY), getCurrentUser()]);
  // Another account may have used this phone since.
  return cached && cached.userId === user?.id ? cached : null;
}

export const cacheProgress = (progress: MyProgress): void => setCachedJSON(CACHE_KEY, progress);

export const getMyWeek = ({ runs, stats }: MyProgress, today: string): MyWeek => ({
  km: getWeekKm(runs, today),
  goalKm: Number(stats.weekly_goal_km) || 0,
  streak: getStreak(runs, today),
});
