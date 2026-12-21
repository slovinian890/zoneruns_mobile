/**
 * Tab-badge counts — mounted once at the app root (inside AuthGuard, so a
 * session already exists).
 *
 * Keeps one realtime subscription for everything a badge can be about (new
 * posts, new followers, incoming and read direct messages) so the Feed and
 * Social tabs update while you're looking at another tab, instead of only
 * finding out the next time you open them. Counts come from
 * services/notificationCountsService.ts; this only tracks who is signed in,
 * listens, and hands screens a way to say "seen".
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { AppState } from 'react-native';
import type { RealtimeChannel } from '@supabase/supabase-js';

import { getUnreadMessageCount } from '@/services/messagesService';
import {
  getNewFeedPostCount,
  getNewFollowerCount,
  markFeedSeen,
  markFollowersSeen,
} from '@/services/notificationCountsService';
import { supabase } from '@/services/supabase';

type NotificationBadgesValue = {
  /** Posts by other people since the feed was last loaded. */
  feedCount: number;
  /** Unread direct messages only — the Messages button's own badge. */
  messageCount: number;
  /** What the Social tab shows: unread messages + new followers. */
  socialCount: number;
  /** Recount everything (after reading a thread, following someone, …). */
  refresh: () => void;
  /** @param upTo created_at of the newest post the feed just showed, if any. */
  markFeedSeen: (upTo?: string) => void;
  /** Clears the new-follower half of the Social badge; messages clear when read. */
  markFollowersSeen: () => void;
};

const NotificationBadgesContext = createContext<NotificationBadgesValue | null>(null);

export function useNotificationBadges(): NotificationBadgesValue {
  const value = useContext(NotificationBadgesContext);
  if (!value) throw new Error('useNotificationBadges must be used inside <NotificationBadgesProvider>');
  return value;
}

export function NotificationBadgesProvider({ children }: PropsWithChildren) {
  const [userId, setUserId] = useState<string | null>(null);
  const [feedCount, setFeedCount] = useState(0);
  const [followerCount, setFollowerCount] = useState(0);
  const [messageCount, setMessageCount] = useState(0);
  // Read inside async callbacks that must not write counts for a user who has
  // since signed out (or a different one who signed in).
  const userIdRef = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    const id = userIdRef.current;
    if (!id) return;
    const [posts, followers, messages] = await Promise.all([
      getNewFeedPostCount(id),
      getNewFollowerCount(id),
      getUnreadMessageCount(),
    ]);
    if (userIdRef.current !== id) return;
    setFeedCount(posts);
    setFollowerCount(followers);
    setMessageCount(messages);
  }, []);

  // ── who is signed in ──
  useEffect(() => {
    // Dedup against onAuthStateChange's immediate INITIAL_SESSION event (the
    // same id getSession() already handled) and routine TOKEN_REFRESHED ones.
    const applySession = (id: string | null) => {
      if (id === userIdRef.current) return;
      userIdRef.current = id;
      setUserId(id);
      setFeedCount(0);
      setFollowerCount(0);
      setMessageCount(0);
    };

    supabase.auth.getSession().then(({ data }) => applySession(data.session?.user?.id ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) =>
      applySession(session?.user?.id ?? null)
    );
    return () => listener.subscription.unsubscribe();
  }, []);

  // ── initial counts + live updates ──
  useEffect(() => {
    if (!userId) return;
    refresh();

    const channel: RealtimeChannel = supabase
      .channel(`badges:${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'posts' }, (payload) => {
        // The feed is global, so every post counts — except your own, which
        // you just wrote and are about to see anyway.
        if ((payload.new as { user_id?: string }).user_id === userId) return;
        setFeedCount((c) => c + 1);
      })
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'followers', filter: `following_id=eq.${userId}` },
        () => setFollowerCount((c) => c + 1)
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `recipient_id=eq.${userId}` },
        () => setMessageCount((c) => c + 1)
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `recipient_id=eq.${userId}` },
        () => {
          // read_at was just set — one UPDATE event per row says nothing about
          // how many are left, so recount.
          getUnreadMessageCount().then((count) => {
            if (userIdRef.current === userId) setMessageCount(count);
          });
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, refresh]);

  // Realtime only runs while the app is awake; anything that happened while it
  // was backgrounded is picked up here.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  const handleMarkFeedSeen = useCallback((upTo?: string) => {
    const id = userIdRef.current;
    if (!id) return;
    setFeedCount(0);
    // Recount against the new mark: a post that landed while the feed was
    // loading is still unseen, and should come straight back as 1.
    markFeedSeen(id, upTo)
      .then(() => getNewFeedPostCount(id))
      .then((count) => {
        if (userIdRef.current === id) setFeedCount(count);
      });
  }, []);

  const handleMarkFollowersSeen = useCallback(() => {
    const id = userIdRef.current;
    if (!id) return;
    setFollowerCount(0);
    markFollowersSeen(id)
      .then(() => getNewFollowerCount(id))
      .then((count) => {
        if (userIdRef.current === id) setFollowerCount(count);
      });
  }, []);

  const value = useMemo<NotificationBadgesValue>(
    () => ({
      feedCount,
      messageCount,
      socialCount: messageCount + followerCount,
      refresh,
      markFeedSeen: handleMarkFeedSeen,
      markFollowersSeen: handleMarkFollowersSeen,
    }),
    [feedCount, messageCount, followerCount, refresh, handleMarkFeedSeen, handleMarkFollowersSeen]
  );

  return <NotificationBadgesContext.Provider value={value}>{children}</NotificationBadgesContext.Provider>;
}
