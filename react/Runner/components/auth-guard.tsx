import { useEffect, useState } from 'react';
import { useRouter, useSegments } from 'expo-router';
import { ActivityIndicator, StyleSheet } from 'react-native';
import { ThemedView } from '@/components/themed-view';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { watchSignedInUser } from '@/services/supabase';

export default function AuthGuard({ children }: { children: React.ReactNode }) {
  const segments = useSegments();
  const router = useRouter();
  /** Undefined until it's known. */
  const [userId, setUserId] = useState<string | null>();
  const isReady = userId !== undefined;
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];

  useEffect(() => watchSignedInUser(setUserId), []);

  useEffect(() => {
    if (!isReady) return;

    const route = segments[0];
    const isAuthRoute = route === 'signin' || route === 'verify';

    if (!userId && !isAuthRoute) {
      // User not logged in and not on auth page
      router.replace('/signin');
    } else if (userId && isAuthRoute) {
      // User logged in but on auth page
      router.replace('/(tabs)');
    }
  }, [userId, segments, isReady, router]);

  if (!isReady) {
    return (
      <ThemedView style={styles.container}>
        <ActivityIndicator size="large" color={colors.primary} />
      </ThemedView>
    );
  }

  return <>{children}</>;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    backgroundColor: 'transparent',
  },
});
