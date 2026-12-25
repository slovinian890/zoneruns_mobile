import { supabase, Run, UpdateRunInput, PaginationParams, PaginatedResponse } from './supabase';
import { getCurrentUser } from './authService';
import type { RunSummary } from './runProgress';

// ============================================
// HELPER FUNCTIONS
// ============================================

/**
 * Convert duration in seconds to PostgreSQL interval string
 */
export const secondsToInterval = (seconds: number): string => {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

/**
 * Convert PostgreSQL interval string to seconds
 */
export const intervalToSeconds = (interval: string | null): number => {
  if (!interval) return 0;
  
  // Handle different interval formats
  // Format: "HH:MM:SS" or "X hours Y mins Z secs"
  const timeMatch = interval.match(/(\d+):(\d+):(\d+)/);
  if (timeMatch) {
    const [, hours, minutes, seconds] = timeMatch;
    return parseInt(hours) * 3600 + parseInt(minutes) * 60 + parseInt(seconds);
  }

  // Try parsing verbose format
  let totalSeconds = 0;
  const hoursMatch = interval.match(/(\d+)\s*hour/);
  const minsMatch = interval.match(/(\d+)\s*min/);
  const secsMatch = interval.match(/(\d+)\s*sec/);
  
  if (hoursMatch) totalSeconds += parseInt(hoursMatch[1]) * 3600;
  if (minsMatch) totalSeconds += parseInt(minsMatch[1]) * 60;
  if (secsMatch) totalSeconds += parseInt(secsMatch[1]);
  
  return totalSeconds;
};

/**
 * Calculate pace (seconds per km) from distance and duration
 */
export const calculatePace = (distanceKm: number, durationSeconds: number): string => {
  if (distanceKm <= 0 || durationSeconds <= 0) return '0:00';
  
  const paceSeconds = durationSeconds / distanceKm;
  const minutes = Math.floor(paceSeconds / 60);
  const seconds = Math.floor(paceSeconds % 60);
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
};

/** A date as YYYY-MM-DD in the phone's own time zone. toISOString() would give the UTC day, which is still yesterday just after midnight in Europe. */
export const localDateYmd = (date: Date): string =>
  `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`;

// ============================================
// RUN CRUD OPERATIONS
// ============================================

/** Enough for a daily streak of more than a year. */
const RUN_SUMMARY_LIMIT = 400;

/**
 * The signed-in runner's runs without their routes, newest first, for the
 * numbers on Profile. Null when they couldn't be loaded.
 */
export const getMyRunSummaries = async (): Promise<RunSummary[] | null> => {
  try {
    const user = await getCurrentUser();
    if (!user) return null;

    const { data, error } = await supabase
      .from('runs')
      .select('id, title, run_date, run_time, distance_km, duration, territory_claims(id)')
      .eq('user_id', user.id)
      .is('duplicate_of', null)
      .order('run_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(RUN_SUMMARY_LIMIT);

    if (error) {
      console.warn('getMyRunSummaries error:', error.message);
      return null;
    }
    return data;
  } catch (e) {
    console.warn('getMyRunSummaries exception:', e);
    return null;
  }
};

/**
 * Get a single run by ID
 */
export const getRun = async (runId: string): Promise<{ success: boolean; run?: Run; error?: string }> => {
  try {
    const { data, error } = await supabase
      .from('runs')
      .select('*, territory_claims(id)')
      .eq('id', runId)
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, run: data };
  } catch (error) {
    console.error('Get run error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};

/**
 * Get user's run history with pagination
 */
export const getUserRuns = async (
  userId?: string,
  pagination: PaginationParams = {}
): Promise<PaginatedResponse<Run>> => {
  const { page = 1, limit = 20 } = pagination;
  const offset = (page - 1) * limit;

  try {
    const user = userId ? { id: userId } : await getCurrentUser();
    if (!user) {
      return { data: [], count: 0, page, limit, hasMore: false };
    }

    // Get total count
    const { count } = await supabase
      .from('runs')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', user.id);

    // Get paginated data
    const { data, error } = await supabase
      .from('runs')
      .select('*, territory_claims(id)')
      .eq('user_id', user.id)
      .order('run_date', { ascending: false })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error('Get user runs error:', error);
      return { data: [], count: 0, page, limit, hasMore: false };
    }

    const totalCount = count ?? 0;
    return {
      data: data ?? [],
      count: totalCount,
      page,
      limit,
      hasMore: offset + limit < totalCount,
    };
  } catch (error) {
    console.error('Get user runs error:', error);
    return { data: [], count: 0, page, limit, hasMore: false };
  }
};

/**
 * Get recent runs (for dashboard)
 */
export const getRecentRuns = async (count: number = 5): Promise<Run[]> => {
  try {
    const user = await getCurrentUser();
    if (!user) return [];

    const { data, error } = await supabase
      .from('runs')
      .select('*')
      .eq('user_id', user.id)
      .order('run_date', { ascending: false })
      .limit(count);

    if (error) {
      console.error('Get recent runs error:', error);
      return [];
    }

    return data ?? [];
  } catch (error) {
    console.error('Get recent runs error:', error);
    return [];
  }
};

/**
 * Update a run
 */
export const updateRun = async (
  runId: string,
  input: UpdateRunInput
): Promise<{ success: boolean; run?: Run; error?: string }> => {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: 'User not authenticated' };
    }

    const { data, error } = await supabase
      .from('runs')
      .update(input)
      .eq('id', runId)
      .eq('user_id', user.id) // Ensure user owns the run
      .select()
      .single();

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true, run: data };
  } catch (error) {
    console.error('Update run error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};

/**
 * Delete a run
 */
export const deleteRun = async (runId: string): Promise<{ success: boolean; error?: string }> => {
  try {
    const user = await getCurrentUser();
    if (!user) {
      return { success: false, error: 'User not authenticated' };
    }

    const { error } = await supabase
      .from('runs')
      .delete()
      .eq('id', runId)
      .eq('user_id', user.id); // Ensure user owns the run

    if (error) {
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (error) {
    console.error('Delete run error:', error);
    return { success: false, error: 'An unexpected error occurred' };
  }
};
