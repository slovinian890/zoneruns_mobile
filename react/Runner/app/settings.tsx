import { useCallback, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet } from 'react-native';
import Constants from 'expo-constants';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAmbientVariant } from '@/components/ambient-background';
import { useStore } from '@/components/store-provider';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { ScreenHeader } from '@/components/ui/screen-header';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SettingsRow, SettingsSection, SettingsSwitchRow } from '@/components/ui/settings-list';
import { PRIVACY_URL, SUPPORT_URL, TERMS_URL } from '@/constants/store-products';
import { Spacing } from '@/constants/theme';
import { useAppSettings } from '@/hooks/use-app-settings';
import { COUNTDOWN_OPTIONS, updateAppSettings, type AppSettings } from '@/services/appSettings';
import { deleteAccount, getCurrentUser, signOut } from '@/services/authService';
import * as Haptics from '@/services/haptics';
import { LIVE_AUDIENCES, type LiveAudience } from '@/services/liveAudience';
import { unregisterFromPushes } from '@/services/notificationsService';
import { askForPremium } from '@/services/premiumRequest';
import { getCachedIsPremium, getCurrentProfile } from '@/services/profileService';
import { showError } from '@/services/toast';
import { startTour } from '@/services/tour';

const COUNTDOWN_SEGMENTS = COUNTDOWN_OPTIONS.map((seconds) => ({
  key: String(seconds),
  label: seconds === 0 ? 'Off' : `${seconds}s`,
}));

const AUDIENCE_LABELS: Record<LiveAudience, string> = { off: 'Nobody', friends: 'Friends', everyone: 'Everyone' };
const AUDIENCE_SEGMENTS = LIVE_AUDIENCES.map((key) => ({ key, label: AUDIENCE_LABELS[key] }));

/** Longest that signing out waits to stop this phone's notifications. */
const UNREGISTER_TIMEOUT_MS = 3000;

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const store = useStore();
  const settings = useAppSettings();
  const [isPremium, setIsPremium] = useState(false);
  const [email, setEmail] = useState<string | null>(null);
  useAmbientVariant('default');

  useFocusEffect(
    useCallback(() => {
      getCurrentUser().then((user) => setEmail(user?.email ?? null));
      getCachedIsPremium().then((cached) => {
        if (cached !== null) setIsPremium(cached);
      });
      getCurrentProfile().then(({ profile }) => {
        if (profile) setIsPremium(profile.is_premium);
      });
    }, [])
  );

  // The tick comes after the change, so switching vibration on can be felt
  // and switching it off stays silent.
  const change = async (update: Partial<AppSettings>) => {
    await updateAppSettings(update);
    Haptics.selectionAsync();
  };

  const changeCountdown = (key: string) => {
    const countdownSeconds = COUNTDOWN_OPTIONS.find((seconds) => String(seconds) === key);
    if (countdownSeconds !== undefined) updateAppSettings({ countdownSeconds });
  };

  // Signing out swaps the tabs for the sign-in screen. Settings sits on top of
  // them, so it has to close first or the old account's tabs stay underneath.
  const closeSettings = () => {
    if (router.canDismiss()) router.dismissAll();
  };

  // While still signed in: afterwards the server no longer lets us remove this
  // phone, and it would keep getting this account's alerts. Offline it can't
  // be done, so it may not hold up signing out.
  const stopPushes = async () => {
    const user = await getCurrentUser();
    if (!user) return;
    await Promise.race([
      unregisterFromPushes(user.id),
      new Promise((resolve) => setTimeout(resolve, UNREGISTER_TIMEOUT_MS)),
    ]);
  };

  const confirmSignOut = () => {
    Alert.alert('Sign out', 'Are you sure you want to sign out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          closeSettings();
          await stopPushes();
          await signOut();
          router.replace('/signin');
        },
      },
    ]);
  };

  // Apple Guideline 5.1.1(v): account deletion must be reachable in-app, not
  // just "contact support". delete_my_account() drops the auth.users row and
  // every table FK'd to it cascades from there — this is permanent.
  const confirmDeleteAccount = () => {
    Alert.alert(
      'Delete account',
      'This permanently deletes your account, runs, tiles, posts, messages, coins and heroes. This cannot be undone.\n\nAn active Premium subscription is not cancelled automatically. Cancel it in Settings → Apple ID → Subscriptions.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: async () => {
            closeSettings();
            const result = await deleteAccount();
            if (!result.success) {
              showError('Your account wasn’t deleted', result.error || 'Check your internet and try again.');
              return;
            }
            router.replace('/signin');
          },
        },
      ]
    );
  };

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader title="Settings" onBack={() => router.back()} />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}
        showsVerticalScrollIndicator={false}>
        <SettingsSection title="Running">
          <SettingsRow icon="stopwatch" title="Start countdown" subtitle="Time to put your phone away">
            <SegmentedControl
              segments={COUNTDOWN_SEGMENTS}
              value={String(settings.countdownSeconds)}
              onChange={changeCountdown}
            />
          </SettingsRow>
          <SettingsSwitchRow
            icon="sun.max.fill"
            title="Keep screen on"
            subtitle="Off saves battery during runs"
            value={settings.keepScreenOn}
            onChange={(keepScreenOn) => change({ keepScreenOn })}
          />
        </SettingsSection>

        <SettingsSection title="Notifications">
          <SettingsSwitchRow
            icon="bubble.left.fill"
            title="Messages"
            subtitle="From friends and your groups"
            value={settings.messageAlerts}
            onChange={(messageAlerts) => change({ messageAlerts })}
          />
          <SettingsSwitchRow
            icon="heart.fill"
            title="Followers and reactions"
            subtitle="New followers, reactions and comments"
            value={settings.socialAlerts}
            onChange={(socialAlerts) => change({ socialAlerts })}
          />
          <SettingsSwitchRow
            icon="bell.fill"
            title="Attack alerts"
            subtitle="When someone takes or weakens your tiles"
            value={settings.attackAlerts}
            onChange={(attackAlerts) => change({ attackAlerts })}
          />
        </SettingsSection>

        <SettingsSection title="Privacy">
          <SettingsSwitchRow
            icon="dot.radiowaves.left.and.right"
            title="Show when I’m running"
            subtitle="Your followers see “Running” by your name, and your song"
            value={settings.shareLiveRun}
            onChange={(shareLiveRun) => change({ shareLiveRun })}
          />
          <SettingsRow
            icon="map.fill"
            title="Who can watch my runs live"
            subtitle="They see where you are on the map, as you run. Counts from your next run. Friends are runners you follow who follow you back.">
            <SegmentedControl
              segments={AUDIENCE_SEGMENTS}
              value={settings.liveTiles ?? 'off'}
              onChange={(key) => updateAppSettings({ liveTiles: key as LiveAudience })}
            />
          </SettingsRow>
          <SettingsRow icon="hand.raised.fill" title="Blocked runners" onPress={() => router.push('/blocked-users')} />
          <SettingsRow
            icon="gearshape.fill"
            title="Phone permissions"
            subtitle="Location, notifications, camera"
            onPress={() => Linking.openSettings()}
          />
        </SettingsSection>

        <SettingsSection title="Look and feel">
          <SettingsSwitchRow
            icon="iphone.radiowaves.left.and.right"
            title="Vibration"
            subtitle="Taps, new tiles and countdowns"
            value={settings.haptics}
            onChange={(haptics) => change({ haptics })}
          />
          <SettingsSwitchRow
            icon="sparkles"
            title="Moving background"
            subtitle="Turn off to save battery"
            value={settings.movingBackground}
            onChange={(movingBackground) => change({ movingBackground })}
          />
        </SettingsSection>

        <SettingsSection title="Premium">
          {isPremium ? (
            <SettingsRow icon="crown.fill" title="Manage subscription" onPress={store.manageSubscription} />
          ) : (
            <SettingsRow
              icon="crown.fill"
              title="Get Premium"
              subtitle="Tile skins, hot zones, Ghost Runs"
              onPress={() => askForPremium(router)}
            />
          )}
          {store.isAvailable && (
            <SettingsRow
              icon="arrow.clockwise"
              title={store.isRestoring ? 'Restoring…' : 'Restore purchases'}
              onPress={store.restore}
              disabled={store.isRestoring}
            />
          )}
        </SettingsSection>

        <SettingsSection title="Help">
          <SettingsRow
            icon="info.circle.fill"
            title="Show me around"
            subtitle="What every button does"
            onPress={() => {
              closeSettings();
              startTour();
            }}
          />
          <SettingsRow icon="questionmark.circle.fill" title="Help and support" onPress={() => Linking.openURL(SUPPORT_URL)} />
          <SettingsRow icon="doc.text.fill" title="Terms of Use" onPress={() => Linking.openURL(TERMS_URL)} />
          <SettingsRow icon="lock.fill" title="Privacy Policy" onPress={() => Linking.openURL(PRIVACY_URL)} />
        </SettingsSection>

        <SettingsSection title="Account">
          <SettingsRow
            icon="arrow.right.square.fill"
            title="Sign out"
            subtitle={email ? `Signed in as ${email}` : undefined}
            onPress={confirmSignOut}
          />
          <SettingsRow icon="trash.fill" title="Delete account" danger onPress={confirmDeleteAccount} />
        </SettingsSection>

        <ThemedText type="caption" variant="secondary" style={styles.version}>
          ZoneRuns {Constants.expoConfig?.version}
        </ThemedText>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  content: {
    padding: Spacing.md,
  },
  version: {
    textAlign: 'center',
  },
});
