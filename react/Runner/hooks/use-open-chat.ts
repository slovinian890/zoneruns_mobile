import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { clearChatNotifications, enterChat, type OpenChat } from '@/services/openChat';

/**
 * For a chat screen: no notifications for the chat being read, and `reload`
 * when the app comes back to the front, because messages that arrived in the
 * meantime are not delivered live.
 */
export function useOpenChat(type: OpenChat['type'], id: string | undefined, reload: () => void): void {
  const latestReload = useRef(reload);
  useEffect(() => {
    latestReload.current = reload;
  });

  useFocusEffect(
    useCallback(() => {
      if (!id) return;
      const chat = { type, id };
      const leave = enterChat(chat);
      void clearChatNotifications(chat);

      const appState = AppState.addEventListener('change', (state) => {
        if (state !== 'active') return;
        void clearChatNotifications(chat);
        latestReload.current();
      });
      return () => {
        appState.remove();
        leave();
      };
    }, [type, id]),
  );
}
