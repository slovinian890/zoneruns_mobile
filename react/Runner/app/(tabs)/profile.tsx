import { ActivityIndicator, StyleSheet } from 'react-native';

import { useAmbientVariant } from '@/components/ambient-background';
import { MyProfile } from '@/components/profile/my-profile';
import { ThemedView } from '@/components/themed-view';
import { EmptyState } from '@/components/ui/empty-state';
import { AuroraColors } from '@/constants/theme';
import { useMyProfile } from '@/hooks/use-my-profile';

export default function ProfileScreen() {
  const profile = useMyProfile();
  const { card, isLoading, reload } = profile;
  useAmbientVariant(isLoading && !card ? 'loading' : 'default');

  if (card) return <MyProfile {...profile} card={card} />;
  return (
    <ThemedView style={styles.placeholder}>
      {isLoading ? (
        <ActivityIndicator size="large" color={AuroraColors.primary} accessibilityLabel="Loading your profile" />
      ) : (
        <EmptyState
          icon="person.fill"
          title="Your profile couldn’t be loaded"
          subtitle="Check your connection and try again."
          ctaLabel="Try again"
          onPressCta={() => void reload()}
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  placeholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
});
