/**
 * The numbers behind the Feed and Social tab badges.
 *
 * Direct messages already carry their own read state in the database
 * (messages.read_at, counted by messagesService.getUnreadMessageCount), but
 * "new posts" and "new followers" have none — nothing in the schema records
 * that you looked at the feed. So this keeps a per-user last-seen timestamp on
 * the device and counts the rows newer than it. The very first read stamps
 * "now", so a fresh install doesn't open on a badge for the app's entire
 * history, and a mark never moves backwards (a feed page whose newest post
 * predates the mark must not un-see anything).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { supabase } from './supabase';

const SEEN_PREFIX = '@runner:seen:';

type SeenKind = 'feed' | 'followers' | `group-${string}`;

const seenKey = (kind: SeenKind, userId: string) => `${SEEN_PREFIX}${kind}:${userId}`;

/** Last-seen mark for this user, stamping "now" the first time it's asked for. */
async function getSeenAt(kind: SeenKind, userId: string): Promise<string> {
  try {
    const stored = await AsyncStorage.getItem(seenKey(kind, userId));
    if (stored) return stored;
  } catch {
    // unreadable storage — fall through and treat everything older than now as seen
  }
  const now = new Date().toISOString();
  await markSeen(kind, userId, now);
  return now;
}

/**
 * Move the last-seen mark forward to `at` (default: now). Older marks are
 * ignored so this is safe to call with the newest row a screen happens to have.
 */
async function markSeen(kind: SeenKind, userId: string, at?: string): Promise<void> {
  const next = at ?? new Date().toISOString();
  try {
    const stored = await AsyncStorage.getItem(seenKey(kind, userId));
    if (stored && stored >= next) return;
    await AsyncStorage.setItem(seenKey(kind, userId), next);
  } catch {
    // best-effort — a failed write just means the badge reappears next launch
  }
}

/** Posts by other people added since the feed was last looked at. */
export async function getNewFeedPostCount(userId: string): Promise<number> {
  try {
    const since = await getSeenAt('feed', userId);
    const { count, error } = await supabase
      .from('posts')
      .select('id', { count: 'exact', head: true })
      .gt('created_at', since)
      .neq('user_id', userId);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

/** People who started following this user since the Social tab was last opened. */
export async function getNewFollowerCount(userId: string): Promise<number> {
  try {
    const since = await getSeenAt('followers', userId);
    const { count, error } = await supabase
      .from('followers')
      .select('id', { count: 'exact', head: true })
      .eq('following_id', userId)
      .gt('created_at', since);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

/** Messages by others in a group's chat since it was last open on this phone. */
export async function getNewGroupMessageCount(userId: string, groupId: string): Promise<number> {
  try {
    const since = await getSeenAt(`group-${groupId}`, userId);
    const { count, error } = await supabase
      .from('group_messages')
      .select('id', { count: 'exact', head: true })
      .eq('group_id', groupId)
      .neq('sender_id', userId)
      .gt('created_at', since);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

export const markGroupChatSeen = (userId: string, groupId: string): Promise<void> => markSeen(`group-${groupId}`, userId);

/** @param upTo created_at of the newest post the feed just showed, if any. */
export const markFeedSeen = (userId: string, upTo?: string): Promise<void> => markSeen('feed', userId, upTo);

export const markFollowersSeen = (userId: string): Promise<void> => markSeen('followers', userId);
