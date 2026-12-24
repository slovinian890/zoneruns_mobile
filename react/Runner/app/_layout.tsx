import { DarkTheme, ThemeProvider, type Theme } from '@react-navigation/native';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import 'react-native-reanimated';

import AuthGuard from '@/components/auth-guard';
import { AmbientBackgroundProvider } from '@/components/ambient-background';
import { AttackAlertProvider } from '@/components/attack-alert-provider';
import { DailyLoginProvider } from '@/components/daily-login-provider';
import { NotificationBadgesProvider } from '@/components/notification-badges-provider';
import { StoreProvider } from '@/components/store-provider';
import { MapPicturePainter } from '@/components/feed/map-picture-painter';
import { ToastHost } from '@/components/ui/toast-host';
import { AuroraColors } from '@/constants/theme';
// Registers the background-location task at module load, before any
// screen mounts — required so Android/iOS can wake it while backgrounded.
import '@/services/locationTask';

export const unstable_settings = {
  anchor: '(tabs)',
};

// React Navigation's own screen containers, back-gesture tint and any
// default separators all read from this — without it they'd stay on RN
// Navigation's stock near-black instead of the app's actual palette.
const AppNavigationTheme: Theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: 'transparent', // let <AmbientBackgroundProvider/> show through
    card: AuroraColors.bgElevated,
    border: AuroraColors.border,
    primary: AuroraColors.primary,
    text: AuroraColors.text,
    notification: AuroraColors.danger,
  },
};

/**
 * On iOS the Premium popup blurs whatever is behind it by itself. Android's
 * BlurView can't see past its own screen, so there the screens underneath are
 * blurred directly while the popup is open (Android 12+, ignored below that).
 */
function AppStack() {
  const blurBehindPaywall = usePathname() === '/premium-paywall' && Platform.OS === 'android';

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: [styles.screen, blurBehindPaywall && styles.screenBehindPaywall],
      }}>
      <Stack.Screen name="signin" options={{ presentation: 'fullScreenModal' }} />
      <Stack.Screen name="verify" options={{ presentation: 'fullScreenModal' }} />
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
      <Stack.Screen name="user-profile" options={{ headerShown: false }} />
      <Stack.Screen name="messages" options={{ headerShown: false }} />
      <Stack.Screen name="chat" options={{ headerShown: false }} />
      <Stack.Screen name="groups" options={{ headerShown: false }} />
      <Stack.Screen name="create-group" options={{ headerShown: false }} />
      <Stack.Screen name="group-detail" options={{ headerShown: false }} />
      <Stack.Screen name="group-chat" options={{ headerShown: false }} />
      <Stack.Screen name="runs" options={{ headerShown: false }} />
      <Stack.Screen name="analytics" options={{ headerShown: false }} />
      <Stack.Screen name="badges" options={{ headerShown: false }} />
      <Stack.Screen name="leaderboard" options={{ headerShown: false }} />
      <Stack.Screen name="heroes" options={{ headerShown: false }} />
      <Stack.Screen name="replay" options={{ headerShown: false }} />
      <Stack.Screen name="store" options={{ headerShown: false }} />
      <Stack.Screen name="settings" options={{ headerShown: false }} />
      <Stack.Screen name="blocked-users" options={{ headerShown: false }} />
      <Stack.Screen
        name="premium-paywall"
        options={{ presentation: 'transparentModal', animation: 'none', contentStyle: styles.screen }}
      />
    </Stack>
  );
}

export default function RootLayout() {
  useEffect(() => {
    // Initialize offline queue on app start (lazy load to prevent blocking)
    const initOfflineQueue = async () => {
      try {
        const { offlineQueue } = await import('@/services/offlineQueue');
        await offlineQueue.init();
      } catch (error) {
        console.error('Failed to initialize offline queue:', error);
      }
    };
    
    initOfflineQueue();

    // Cleanup on unmount
    return () => {
      import('@/services/offlineQueue').then(({ offlineQueue }) => {
        offlineQueue.cleanup();
      }).catch(() => {});
    };
  }, []);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ThemeProvider value={AppNavigationTheme}>
          <MapPicturePainter />
          <AmbientBackgroundProvider>
            <AuthGuard>
              <DailyLoginProvider>
                <StoreProvider>
                  <AttackAlertProvider>
                    <NotificationBadgesProvider>
                      <AppStack />
                      <ToastHost />
                      <StatusBar style="light" />
                    </NotificationBadgesProvider>
                  </AttackAlertProvider>
                </StoreProvider>
              </DailyLoginProvider>
            </AuthGuard>
          </AmbientBackgroundProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  screen: { backgroundColor: 'transparent' }, // let <AmbientBackgroundProvider/> show through
  screenBehindPaywall: { filter: [{ blur: 20 }, { brightness: 0.7 }] },
});
