/**
 * Reporting and blocking (App Store Review Guideline 1.2).
 *
 * Blocking is enforced in the database (see
 * supabase/migrations/030_report_and_block.sql): once a block exists, posts,
 * comments and messages between the two users are hidden in both directions.
 * Reports land in the `content_reports` table for the developer to review.
 */
import { supabase, type Profile } from './supabase';
import { getCurrentUser } from './authService';
import { rememberFollowing } from './followedRunners';

export type ReportedContentType = 'user' | 'post' | 'comment' | 'message' | 'group_message';

export const REPORT_REASONS = [
  'Spam',
  'Harassment or hate',
  'Nudity or sexual content',
  'Something else',
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

type ActionResult = { success: boolean; error?: string };

export const reportContent = async (report: {
  contentType: ReportedContentType;
  reportedUserId: string;
  contentId?: string;
  reason: ReportReason;
}): Promise<ActionResult> => {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Not signed in' };

  const { error } = await supabase.from('content_reports').insert({
    reporter_id: user.id,
    reported_user_id: report.reportedUserId,
    content_type: report.contentType,
    content_id: report.contentId ?? null,
    reason: report.reason,
  });
  return error ? { success: false, error: error.message } : { success: true };
};

export const blockUser = async (userId: string): Promise<ActionResult> => {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Not signed in' };

  const { error } = await supabase
    .from('blocked_users')
    .upsert({ blocker_id: user.id, blocked_id: userId }, { ignoreDuplicates: true });
  if (error) return { success: false, error: error.message };

  // A block also ends the follow relationship both ways.
  await supabase
    .from('followers')
    .delete()
    .or(`and(follower_id.eq.${user.id},following_id.eq.${userId}),and(follower_id.eq.${userId},following_id.eq.${user.id})`);
  rememberFollowing(userId, false);
  return { success: true };
};

export const unblockUser = async (userId: string): Promise<ActionResult> => {
  const user = await getCurrentUser();
  if (!user) return { success: false, error: 'Not signed in' };

  const { error } = await supabase
    .from('blocked_users')
    .delete()
    .eq('blocker_id', user.id)
    .eq('blocked_id', userId);
  return error ? { success: false, error: error.message } : { success: true };
};

export type BlockedUser = Pick<Profile, 'id' | 'username' | 'display_name' | 'avatar_url'>;

/** Everyone the signed-in user has blocked, most recent first. */
export const getBlockedUsers = async (): Promise<{ success: boolean; users: BlockedUser[]; error?: string }> => {
  const user = await getCurrentUser();
  if (!user) return { success: false, users: [], error: 'Not signed in' };

  const { data: blocks, error } = await supabase
    .from('blocked_users')
    .select('blocked_id')
    .eq('blocker_id', user.id)
    .order('created_at', { ascending: false });
  if (error) return { success: false, users: [], error: error.message };
  if (blocks.length === 0) return { success: true, users: [] };

  const ids: string[] = blocks.map((block) => block.blocked_id);
  const { data: profiles, error: profilesError } = await supabase
    .from('profiles')
    .select('id, username, display_name, avatar_url')
    .in('id', ids);
  if (profilesError) return { success: false, users: [], error: profilesError.message };

  const byId = new Map((profiles as BlockedUser[]).map((profile) => [profile.id, profile]));
  return { success: true, users: ids.flatMap((id) => byId.get(id) ?? []) };
};

/** Whether the signed-in user has blocked `userId`. */
export const hasBlocked = async (userId: string): Promise<boolean> => {
  const user = await getCurrentUser();
  if (!user) return false;

  const { data } = await supabase
    .from('blocked_users')
    .select('blocked_id')
    .eq('blocker_id', user.id)
    .eq('blocked_id', userId)
    .maybeSingle();
  return !!data;
};
