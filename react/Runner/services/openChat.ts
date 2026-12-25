/**
 * The chat on the screen right now. Its own messages need no notification, and
 * the ones already in the phone's list are cleared once it's opened.
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export interface OpenChat {
  type: 'message' | 'group_message';
  /** The other runner, or the group. */
  id: string;
}

let current: OpenChat | null = null;

/** Returns what to call when it leaves the screen. */
export function enterChat(chat: OpenChat): () => void {
  current = chat;
  return () => {
    // Another chat may have opened on top before this one left.
    if (current === chat) current = null;
  };
}

function belongsTo(chat: OpenChat, data: Record<string, unknown> | null | undefined): boolean {
  return data?.type === chat.type && (chat.type === 'message' ? data.userId : data.groupId) === chat.id;
}

export const isOpenChat = (data: Record<string, unknown> | null | undefined): boolean =>
  current !== null && belongsTo(current, data);

export async function clearChatNotifications(chat: OpenChat): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const shown = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      shown
        .filter(({ request }) => belongsTo(chat, request.content.data))
        .map(({ request }) => Notifications.dismissNotificationAsync(request.identifier)),
    );
  } catch (e) {
    console.warn('clearChatNotifications exception:', e);
  }
}
