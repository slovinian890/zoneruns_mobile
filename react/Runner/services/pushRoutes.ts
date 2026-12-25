/**
 * Where tapping a push leads. `data` is written by the server
 * (supabase/functions/_shared/queuedPush.ts and attackPush.ts).
 */
import type { Href, Router } from 'expo-router';

/** A tab is already there underneath; any other screen opens on top. */
export type PushTarget = { tab: Href } | { screen: Href };

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);

/** Null for a notification that leads nowhere, like the live run, and for kinds this version doesn't know. */
export function pushTarget(data: Record<string, unknown> | null | undefined): PushTarget | null {
  const userId = text(data?.userId);
  const groupId = text(data?.groupId);

  switch (data?.type) {
    case 'message':
      return userId ? { screen: { pathname: '/chat', params: { userId } } } : null;
    case 'group_message':
      return groupId ? { screen: { pathname: '/group-chat', params: { groupId } } } : null;
    case 'follow':
      return userId ? { screen: { pathname: '/user-profile', params: { userId } } } : null;
    case 'reaction':
    case 'comment':
      return { tab: '/(tabs)/feed' };
    case 'attack':
      return { tab: '/(tabs)/map' };
    default:
      return null;
  }
}

export function openPushTarget(router: Router, target: PushTarget): void {
  if ('screen' in target) router.push(target.screen);
  // From a screen above the tabs, `navigate` would open a second set of tabs.
  else if (router.canDismiss()) router.dismissTo(target.tab);
  else router.navigate(target.tab);
}
