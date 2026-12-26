import { useCallback, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAmbientVariant } from '@/components/ambient-background';
import { useNotificationBadges } from '@/components/notification-badges-provider';
import { PillButton } from '@/components/profile/pill-button';
import { ThemedView } from '@/components/themed-view';
import { EmptyState } from '@/components/ui/empty-state';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow, listRowDividerStyle } from '@/components/ui/list-row';
import { ScreenHeader } from '@/components/ui/screen-header';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SkeletonPage } from '@/components/ui/skeleton';
import { AuroraColors, Spacing } from '@/constants/theme';
import { useFollowedRunners } from '@/hooks/use-followed-runners';
import { getCurrentUser } from '@/services/authService';
import { refreshFollowedRunners } from '@/services/followedRunners';
import { keepSame } from '@/services/keepSame';
import { followUser, getFollowers, getFollowing } from '@/services/socialService';
import type { Profile } from '@/services/supabase';
import { showError } from '@/services/toast';

type ListName = 'followers' | 'following';

const PAGE_SIZE = 50;
/** The server gives 1000 rows at most. */
const MAX_PEOPLE = 1000;

interface People {
  people: Profile[];
  count: number;
}

/** One of the two lists. It loads again from the top, so nobody is missed or doubled when it changed meanwhile. */
function usePeople(list: ListName) {
  const [loaded, setLoaded] = useState<People | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const limit = useRef(PAGE_SIZE);
  /** Only the answer to the last question counts. */
  const lastAsked = useRef(0);

  const reload = useCallback(async () => {
    const asked = ++lastAsked.current;
    const user = await getCurrentUser();
    const load = list === 'followers' ? getFollowers : getFollowing;
    const result = user && (await load(user.id, { limit: limit.current }));
    if (asked !== lastAsked.current) return;
    setHasFailed(!result || !!result.error);
    if (result && !result.error) {
      const latest = { people: result.data, count: result.count };
      setLoaded((shown) => keepSame(shown, latest));
    }
  }, [list]);

  const loadMore = () => {
    if (!loaded || loaded.people.length >= loaded.count || limit.current >= MAX_PEOPLE) return;
    // Still waiting for the last ones.
    if (loaded.people.length < limit.current) return;
    limit.current += PAGE_SIZE;
    void reload();
  };

  return { ...loaded, hasFailed, reload, loadMore };
}

const RowDivider = () => <View style={listRowDividerStyle} />;

const withCount = (label: string, count: number | undefined) => (count === undefined ? label : `${label} ${count.toLocaleString('en-US')}`);

/** Who follows the signed-in runner, and whom they follow. Opens from the two numbers on their profile. */
export default function ConnectionsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { list: askedList } = useLocalSearchParams<{ list?: string }>();
  const [shownList, setShownList] = useState<ListName>(askedList === 'following' ? 'following' : 'followers');
  const followers = usePeople('followers');
  const following = usePeople('following');
  const followedIds = useFollowedRunners();
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { markFollowersSeen } = useNotificationBadges();

  const shown = shownList === 'followers' ? followers : following;
  useAmbientVariant(shown.people || shown.hasFailed ? 'default' : 'loading');

  const { reload: reloadFollowers } = followers;
  const { reload: reloadFollowing } = following;
  const reload = useCallback(
    () => Promise.all([reloadFollowers(), reloadFollowing(), refreshFollowedRunners()]),
    [reloadFollowers, reloadFollowing],
  );

  // Also after coming back from a profile, where they may have followed or unfollowed that runner.
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  useFocusEffect(
    useCallback(() => {
      if (shownList === 'followers') markFollowersSeen();
    }, [shownList, markFollowersSeen]),
  );

  const refresh = async () => {
    setIsRefreshing(true);
    await reload();
    setIsRefreshing(false);
  };

  const followBack = async (userId: string) => {
    setBusyIds((ids) => new Set(ids).add(userId));
    const { success, error } = await followUser(userId);
    setBusyIds((ids) => new Set([...ids].filter((id) => id !== userId)));
    if (success) void reloadFollowing();
    else showError('You don’t follow them yet', error || 'Check your internet and try again.');
  };

  const renderRunner = ({ item: runner }: { item: Profile }) => {
    const name = runner.display_name || runner.username;
    // Unknown until the list of followed runners is loaded.
    const canFollowBack = shownList === 'followers' && followedIds !== null && !followedIds.has(runner.id);
    return (
      <ListRow
        userId={runner.id}
        avatarUri={runner.avatar_url}
        title={name}
        subtitle={`@${runner.username}`}
        trailing={
          canFollowBack ? (
            <PillButton
              label="Follow back"
              tone="light"
              busy={busyIds.has(runner.id)}
              onPress={() => void followBack(runner.id)}
              accessibilityLabel={`Follow ${name} back`}
            />
          ) : (
            <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
          )
        }
        onPress={() => router.push({ pathname: '/user-profile', params: { userId: runner.id } })}
      />
    );
  };

  const renderList = () => {
    if (!shown.people) {
      if (!shown.hasFailed) return <SkeletonPage start="circle" />;
      return (
        <EmptyState
          icon="exclamationmark.triangle.fill"
          title="Couldn’t load this list"
          subtitle="Check your internet and try again."
          ctaLabel="Try again"
          onPressCta={() => void reload()}
        />
      );
    }
    return (
      <FlatList
        // Each list starts at its own top.
        key={shownList}
        data={shown.people}
        extraData={[followedIds, busyIds]}
        renderItem={renderRunner}
        keyExtractor={({ id }) => id}
        contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + Spacing.xl }]}
        ItemSeparatorComponent={RowDivider}
        onEndReached={shown.loadMore}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={
          shownList === 'followers' ? (
            <EmptyState icon="person.2.fill" title="Nobody follows you yet" subtitle="Runners who follow you show up here." />
          ) : (
            <EmptyState icon="person.2.fill" title="You don’t follow anyone yet" subtitle="Find runners in the Social tab." />
          )
        }
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => void refresh()} tintColor={AuroraColors.primary} />}
      />
    );
  };

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader title="Your people" onBack={() => router.back()} />
      <SegmentedControl
        segments={[
          { key: 'followers', label: withCount('Followers', followers.count) },
          { key: 'following', label: withCount('Following', following.count) },
        ]}
        value={shownList}
        onChange={(key) => setShownList(key as ListName)}
        style={styles.tabs}
      />
      {renderList()}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  tabs: { marginHorizontal: Spacing.md, marginBottom: Spacing.sm },
  list: { flexGrow: 1, paddingHorizontal: Spacing.md },
});
