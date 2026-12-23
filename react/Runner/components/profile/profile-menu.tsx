import { useCallback, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';

import { IconSymbol } from '@/components/ui/icon-symbol';
import { SettingsRow, SettingsSection } from '@/components/ui/settings-list';
import { AuroraColors } from '@/constants/theme';
import type { WatchRuns } from '@/hooks/use-watch-runs';
import { besedaZaKovance } from '@/services/coinsService';
import { connectSpotify, disconnectSpotify, isSpotifyConnected } from '@/services/spotifyService';

interface ProfileMenuProps {
  /** Null while the balance isn't known yet. */
  coins: number | null;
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
    setBusy(true);
    try {
      const { success, error } = await connectSpotify();
      if (success) setConnected(true);
      else if (error !== 'canceled') Alert.alert('Spotify', error || 'Could not connect to Spotify');
    } finally {
      setBusy(false);
    }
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

/** Everything that hangs off Profile but isn't about how it looks. */
export function ProfileMenu({ coins, watchRuns }: ProfileMenuProps) {
  const router = useRouter();
  const spotify = useSpotifyConnection();

  return (
    <SettingsSection title="More">
      <SettingsRow
        icon="bag.fill"
        title="Store"
        subtitle={coins === null ? 'Coins and Premium' : `${coins.toLocaleString('en-US')} ${besedaZaKovance(coins)} · heroes and Premium`}
        onPress={() => router.push('/store')}
      />
      <SettingsRow icon="star.fill" title="Heroes" subtitle="Unlock and upgrade your heroes" onPress={() => router.push('/heroes')} />
      <SettingsRow
        icon="trophy.fill"
        title="Leaderboard"
        subtitle="Compare yourself with other runners"
        onPress={() => router.push('/leaderboard')}
      />
      <SettingsRow icon="person.2.fill" title="Groups" subtitle="Compete as a team with friends" onPress={() => router.push('/groups')} />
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
