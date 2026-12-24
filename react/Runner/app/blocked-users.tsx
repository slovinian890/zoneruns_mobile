import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAmbientVariant } from '@/components/ambient-background';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow, listRowDividerStyle } from '@/components/ui/list-row';
import { ScreenHeader } from '@/components/ui/screen-header';
import { AuroraColors, Spacing } from '@/constants/theme';
import { getBlockedUsers, unblockUser, type BlockedUser } from '@/services/moderationService';
import { showError } from '@/services/toast';

const RowDivider = () => <View style={listRowDividerStyle} />;

export default function BlockedUsersScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [users, setUsers] = useState<BlockedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  useAmbientVariant(loading ? 'loading' : 'default');

  const load = useCallback(async () => {
    const result = await getBlockedUsers();
    if (result.success) setUsers(result.users);
    setError(result.success ? null : result.error ?? 'Please try again.');
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const unblock = async (user: BlockedUser) => {
    setUnblockingId(user.id);
    const result = await unblockUser(user.id);
    setUnblockingId(null);
    if (result.success) setUsers((all) => all.filter((other) => other.id !== user.id));
    else showError('They’re still blocked', result.error || 'Check your internet and try again.');
  };

  const renderBody = () => {
    if (loading) {
      return (
        <View style={styles.center}>
          <ActivityIndicator color={AuroraColors.primary} />
        </View>
      );
    }
    if (error && users.length === 0) {
      return (
        <EmptyState
          icon="exclamationmark.triangle.fill"
          title="Couldn’t load blocked runners"
          subtitle={error}
          ctaLabel="Try again"
          onPressCta={load}
        />
      );
    }
    if (users.length === 0) {
      return (
        <EmptyState
          icon="hand.raised.fill"
          title="No blocked runners"
          subtitle="You can block someone from the menu on their profile."
        />
      );
    }
    return (
      <FlatList
        data={users}
        keyExtractor={(user) => user.id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + Spacing.xl }]}
        ItemSeparatorComponent={RowDivider}
        renderItem={({ item }) => (
          <ListRow
            userId={item.id}
            avatarUri={item.avatar_url}
            title={item.display_name || item.username}
            subtitle={`@${item.username}`}
            trailing={
              <Button
                label="Unblock"
                variant="secondary"
                loading={unblockingId === item.id}
                disabled={unblockingId !== null}
                onPress={() => unblock(item)}
              />
            }
          />
        )}
      />
    );
  };

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader title="Blocked runners" onBack={() => router.back()} />
      {renderBody()}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    paddingHorizontal: Spacing.md,
  },
});
