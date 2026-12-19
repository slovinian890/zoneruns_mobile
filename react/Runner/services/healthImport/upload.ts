// Garmin sync plan, Phase 3 — calls import-health-run (Phase 2). The only
// place in the app that uploads a watch run; only ever called from the
// review popup's Post button, never from sync.ts.

import { supabase } from '@/services/supabase';
import type { HealthRunUploadBody } from './types';

/**
 * Mirrors supabase/functions/_shared/importRun.ts's ImportRunResult —
 * kept in sync by hand (an RN app and a Deno edge function can't share a
 * literal import). Shaped as a superset of ClaimTerritoryResult so the
 * existing post-run result UI can read it directly.
 */
export interface ImportRunResultLike {
  runId: string;
  status: 'claimed' | 'not_claimed' | 'declined' | 'duplicate' | 'already_imported';
  reason?: string;
  zonesClaimed?: number;
  success?: boolean;
  claim_mode?: 'loop' | 'path';
  claimed_hex_count?: number;
  claimed_area_m2?: number;
  weakened_count?: number;
  neutralized_count?: number;
  bounty_earned?: number;
  total_area_m2?: number;
  stolen?: { user_id: string; area_m2: number; zones_lost: number }[];
  night_bonus?: boolean;
  ghost_active?: boolean;
}

export type UploadHealthRunResult =
  | { success: true; result: ImportRunResultLike }
  | { success: false; error: string };

/**
 * supabase.functions.invoke attaches the signed-in user's JWT itself —
 * import-health-run reads the user id from that, never from the body
 * (see Phase 2). Network/offline failures come back as `{success:false}`
 * so the caller can leave the run in the queue and retry later, per the
 * brief's "if the upload fails (offline), keep the run in the queue" rule.
 */
export async function uploadHealthRun(payload: HealthRunUploadBody): Promise<UploadHealthRunResult> {
  try {
    const { data, error } = await supabase.functions.invoke('import-health-run', { body: payload });
    if (error) {
      return { success: false, error: error.message || 'Upload failed' };
    }
    if (!data || typeof data !== 'object' || 'error' in data) {
      return { success: false, error: (data as { error?: string })?.error ?? 'Upload failed' };
    }
    return { success: true, result: data as ImportRunResultLike };
  } catch (e) {
    console.warn('uploadHealthRun exception:', e);
    return { success: false, error: e instanceof Error ? e.message : 'Network error' };
  }
}
