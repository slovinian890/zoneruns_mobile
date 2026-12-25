import { useCallback, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { IconSymbol } from '@/components/ui/icon-symbol';
import { SettingsRow, SettingsSection } from '@/components/ui/settings-list';
import { AuroraColors } from '@/constants/theme';
import type { WatchRuns } from '@/hooks/use-watch-runs';
import { connectSpotify, disconnectSpotify, isSpotifyConnected } from '@/services/spotifyService';
import { showError } from '@/services/toast';
import { whileBusy } from '@/services/whileBusy';

interface ProfileMenuProps {
  watchRuns: WatchRuns;
}

const connectedMark = <IconSymbol name="checkmark.circle.fill" size={20} color={AuroraColors.primary} />;

function useSpotifyConnection() {
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);

  useFocusEffect(
    useCallback(() => {
      isSpotifyConnected().then(setConnected);
    }, []),
  );

  const connect = async () => {
    await whileBusy(setBusy, async () => {
      const { success, error } = await connectSpotify();
      if (success) setConnected(true);
      else if (error !== 'canceled') showError('Spotify isn’t connected', error || 'Try again in a moment.');
    });
  };

  const disconnect = async () => {
    await disconnectSpotify();
    setConnected(false);
  };

  const press = () => {
    if (!connected) {
      void connect();
      return;
    }
    Alert.alert('Disconnect Spotify', 'Friends will stop seeing what you’re listening to while you run.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: () => void disconnect() },
    ]);
  };

  return { connected, busy, press };
}

function describeSpotify(connected: boolean, busy: boolean): string {
  if (busy) return 'Connecting…';
  return connected ? 'Friends see what you play while you run' : 'Share what you play while you run';
}

function describeWatch({ enabled, busy, lastChecked }: WatchRuns): string {
  if (busy) return 'Checking…';
  if (!enabled) return 'Import outdoor runs from your watch';
  if (!lastChecked) return 'On';
  return `On, last checked at ${new Date(lastChecked).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

/** The apps and watches ZoneRuns works together with. */
export function ProfileMenu({ watchRuns }: ProfileMenuProps) {
  const spotify = useSpotifyConnection();

  return (
    <SettingsSection title="Connected to">
      <SettingsRow
        icon="music.note"
        title="Spotify"
        subtitle={describeSpotify(spotify.connected, spotify.busy)}
        trailing={spotify.connected ? connectedMark : undefined}
        disabled={spotify.busy}
        onPress={spotify.press}
      />
      {Platform.OS === 'ios' && (
        <SettingsRow
          icon="applewatch"
          title="Apple Watch runs"
          subtitle={describeWatch(watchRuns)}
          trailing={watchRuns.enabled ? connectedMark : undefined}
          disabled={watchRuns.busy}
          onPress={watchRuns.openOptions}
        />
      )}
    </SettingsSection>
  );
}
