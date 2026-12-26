import { Alert } from 'react-native';

import { updateAppSettings } from '@/services/appSettings';
import type { LiveAudience } from '@/services/liveAudience';

/**
 * Asks once who may watch the runner's tiles live. Nobody can until they say so.
 * Resolves when they've answered.
 */
export const askLiveAudience = () =>
  new Promise<void>((resolve) => {
    const choose = (liveTiles: LiveAudience) => () => void updateAppSettings({ liveTiles }).then(resolve);
    Alert.alert(
      'Let others watch your runs?',
      'Premium runners can see where you are right now, while your tiles fill in on the map. Tiles within 200 m of your start stay hidden.\n\nFriends are runners you follow who follow you back. You can change this in Settings.',
      [
        { text: 'Nobody', style: 'cancel', onPress: choose('off') },
        { text: 'Friends', onPress: choose('friends') },
        { text: 'Everyone', onPress: choose('everyone') },
      ],
      { cancelable: false },
    );
  });
