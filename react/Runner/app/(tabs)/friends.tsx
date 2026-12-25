import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAmbientVariant } from '@/components/ambient-background';
import { useNotificationBadges } from '@/components/notification-badges-provider';
import { PillButton } from '@/components/profile/pill-button';
import { SuggestedRunnersCard, TopRunnersCard } from '@/components/runner-discovery';
import { MyGroupCard } from '@/components/social/my-group-card';
import { MyRunsCard } from '@/components/social/my-runs-card';
import { ThemedView } from '@/components/themed-view';
import { EmptyState } from '@/components/ui/empty-state';
import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ListRow, listRowDividerStyle } from '@/components/ui/list-row';
import { RunningBadge } from '@/components/ui/running-badge';
import { ScreenHeader } from '@/components/ui/screen-header';
import { SearchBar } from '@/components/ui/search-bar';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SkeletonPage } from '@/components/ui/skeleton';
import { AuroraColors, Spacing } from '@/constants/theme';
import { useMyGroup } from '@/hooks/use-my-group';
import { useMyProgress } from '@/hooks/use-my-progress';
import { useToday } from '@/hooks/use-today';
import { getCurrentUser } from '@/services/authService';
import { keepSame } from '@/services/keepSame';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import { subscribeToRunningFriends, unsubscribeFromRunningFriends, type RunningFriend } from '@/services/presenceService';
import { searchProfiles } from '@/services/profileService';
import { describeActivity, getRunnerActivity, type RunnerActivity } from '@/services/runnerActivityService';
import { getRunnerDiscovery, type RunnerDiscovery } from '@/services/runnerDiscoveryService';
import { followUser, getFollowerCount, getFollowers, getFollowing, getFollowingCount } from '@/services/socialService';
import type { Profile } from '@/services/supabase';
import { showError } from '@/services/toast';

type FollowList = 'following' | 'followers';

const LISTS_CACHE_KEY = 'follow_lists';

interface FollowLists {
  following: Profile[];
  followers: Profile[];
  followingCount: number;
  followerCount: number;
}

async function loadFollowLists(userId: string): Promise<FollowLists> {
  const [following, followers, followerCount, followingCount] = await Promise.all([
    getFollowing(userId),
    getFollowers(userId),
    getFollowerCount(userId),
    getFollowingCount(userId),
  ]);
  // Shown as empty, a list that couldn't load would replace the one the phone remembers.
  if (following.error || followers.error) throw new Error(following.error ?? followers.error);
  return { following: following.data, followers: followers.data, followingCount, followerCount };
}

/** Both follow lists, and what the people on them did lately. */
function useFollowLists() {
  const [myId, setMyId] = useState<string | null>(null);
  const [lists, setLists] = useState<FollowLists | null>(null);
  const [activity, setActivity] = useState<Map<string, RunnerActivity>>(new Map());

  const reload = useCallback(async () => {
    const user = await getCurrentUser();
    if (!user) return;
    setMyId(user.id);
    try {
      const latest = await loadFollowLists(user.id);
      setLists((shown) => keepSame(shown, latest));
      setCachedJSON(LISTS_CACHE_KEY, latest);
      const people = new Set([...latest.following, ...latest.followers].map(({ id }) => id));
      const did = await getRunnerActivity([...people]);
      setActivity((shown) => keepSame(shown, did));
    } catch (error) {
      console.error('Error loading follow lists:', error);
      setLists((shown) => shown ?? { following: [], followers: [], followingCount: 0, followerCount: 0 });
    }
  }, []);

  useEffect(() => {
    getCachedJSON<FollowLists>(LISTS_CACHE_KEY).then((cached) => cached && setLists((shown) => shown ?? cached));
  }, []);

  return { myId, lists, activity, reload };
}

/** Finds runners by name. A slow answer to an older search never replaces a newer one. */
function useRunnerSearch(myId: string | null) {
  const [found, setFound] = useState<Profile[]>([]);
  const latest = useRef('');

  const search = async (query: string) => {
    latest.current = query;
    if (!query) {
      setFound([]);
      return;
    }
    const { profiles } = await searchProfiles(query);
    if (latest.current === query && profiles) setFound(profiles.filter(({ id }) => id !== myId));
  };

  return { found, search };
}

export default function SocialScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const today = useToday();

  const { myId, lists, activity, reload: reloadLists } = useFollowLists();
  const { groups, reload: reloadGroup } = useMyGroup();
  const { progress, reload: reloadRuns } = useMyProgress();
  const [discovery, setDiscovery] = useState<RunnerDiscovery | null>(null);
  const [runningNow, setRunningNow] = useState<Map<string, RunningFriend>>(new Map());
  const { messageCount, markFollowersSeen } = useNotificationBadges();

  const [shownList, setShownList] = useState<FollowList>('following');
  const [query, setQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const { found, search } = useRunnerSearch(myId);
  /** Followed just now, before the lists know it. */
  const [justFollowed, setJustFollowed] = useState<Set<string>>(new Set());
  const [isRefreshing, setIsRefreshing] = useState(false);
  useAmbientVariant(lists ? 'default' : 'loading');

  // Profile opens this tab on one of the two lists.
  const { tab: askedList } = useLocalSearchParams<{ tab?: FollowList }>();
  useEffect(() => {
    // A link from outside the app can hold anything.
    if (askedList !== 'followers' && askedList !== 'following') return;
    setShownList(askedList);
    setIsSearching(false);
    // Used once, so the same list can be asked for again after switching here by hand.
    router.setParams({ tab: undefined });
  }, [askedList, router]);

  useEffect(() => {
    const channel = subscribeToRunningFriends(setRunningNow);
    return () => unsubscribeFromRunningFriends(channel);
  }, []);

  const reloadPeople = useCallback(async () => {
    await Promise.all([reloadLists(), getRunnerDiscovery().then((found) => setDiscovery((shown) => keepSame(shown, found)))]);
    setJustFollowed((ids) => (ids.size > 0 ? new Set() : ids));
  }, [reloadLists]);

  useFocusEffect(
    useCallback(() => {
      void reloadPeople();
      // Opening this tab is what "sees" new followers. Unread messages keep
      // their badge until the thread itself is read.
      markFollowersSeen();
    }, [reloadPeople, markFollowersSeen]),
  );

  const refresh = async () => {
    setIsRefreshing(true);
    await Promise.all([reloadPeople(), reloadGroup(), reloadRuns()]);
    setIsRefreshing(false);
  };

  const follow = async (userId: string) => {
    setJustFollowed((ids) => new Set(ids).add(userId));
    const { success, error } = await followUser(userId);
    if (success) {
      void reloadLists();
      return;
    }
    setJustFollowed((ids) => new Set([...ids].filter((id) => id !== userId)));
    showError('You don’t follow them yet', error || 'Check your internet and try again.');
  };

  const openRunner = (userId: string) => {
    if (userId === myId) router.navigate('/(tabs)/profile');
    else router.push({ pathname: '/user-profile', params: { userId } });
  };

  const isFollowed = (userId: string) => justFollowed.has(userId) || !!lists?.following.some(({ id }) => id === userId);

  const renderRunner = ({ item: runner }: { item: Profile }) => {
    const live = runningNow.get(runner.id);
    const name = runner.display_name || runner.username;
    // Someone's @name only says something new when it isn't their name again.
    const handle = name.toLowerCase() === runner.username.toLowerCase() ? undefined : `@${runner.username}`;
    return (
      <ListRow
        userId={runner.id}
        avatarUri={runner.avatar_url}
        avatarActive={!!live}
        title={name}
        subtitle={live ? undefined : (describeActivity(activity.get(runner.id), today) ?? handle)}
        indicator={live && <RunningBadge track={live.track} />}
        trailing={
          isSearching && !isFollowed(runner.id) ? (
            <PillButton label="Follow" tone="light" onPress={() => void follow(runner.id)} accessibilityLabel={`Follow ${name}`} />
          ) : (
            <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
          )
        }
        onPress={() => openRunner(runner.id)}
      />
    );
  };

  const toggleSearch = () => {
    setIsSearching(!isSearching);
    setQuery('');
    void search('');
  };

  const people = isSearching ? found : (lists?.[shownList] ?? []);
  const emptyTitle = isSearching
    ? query
      ? 'Nobody has that name'
      : 'Search for a runner'
    : shownList === 'following'
      ? 'You don’t follow anyone yet'
      : 'Nobody follows you yet';

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader
        title="Social"
        actions={[
          {
            icon: isSearching ? 'xmark' : 'magnifyingglass',
            onPress: toggleSearch,
            accessibilityLabel: isSearching ? 'Close search' : 'Find runners',
          },
          { icon: 'paperplane.fill', onPress: () => router.push('/messages'), badge: messageCount, accessibilityLabel: 'Messages' },
        ]}>
        {isSearching && (
          <SearchBar
            value={query}
            onChangeText={setQuery}
            onSearch={(text) => void search(text)}
            placeholder="Search by username"
            autoFocus
            style={styles.search}
          />
        )}
      </ScreenHeader>

      {!lists ? (
        <SkeletonPage start="circle" />
      ) : (
        <FlatList
          data={people}
          renderItem={renderRunner}
          keyExtractor={({ id }) => id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[styles.content, { paddingBottom: TAB_BAR_HEIGHT + insets.bottom + Spacing.lg }]}
          ItemSeparatorComponent={() => <View style={listRowDividerStyle} />}
          ListHeaderComponent={
            isSearching ? null : (
              <View style={styles.cards}>
                {groups && (
                  <MyGroupCard
                    groups={groups}
                    onOpenGroup={(groupId) => router.push({ pathname: '/group-detail', params: { groupId } })}
                    onOpenChat={(groupId) => router.push({ pathname: '/group-chat', params: { groupId } })}
                    onOpenGroups={() => router.push('/groups')}
                  />
                )}
                {progress && <MyRunsCard runs={progress.runs} today={today} onOpen={() => router.push('/runs')} />}
                {!!discovery?.topRunners.length && (
                  <TopRunnersCard
                    runners={discovery.topRunners}
                    myId={myId}
                    period={discovery.topRunnersPeriod}
                    onPressRunner={openRunner}
                    onSeeAll={() => router.push('/leaderboard')}
                  />
                )}
                <SegmentedControl
                  segments={[
                    { key: 'following', label: `Following ${lists.followingCount}` },
                    { key: 'followers', label: `Followers ${lists.followerCount}` },
                  ]}
                  value={shownList}
                  onChange={(key) => setShownList(key as FollowList)}
                />
              </View>
            )
          }
          ListEmptyComponent={
            <EmptyState
              icon="person.2.fill"
              title={emptyTitle}
              ctaLabel={isSearching ? undefined : 'Find runners'}
              onPressCta={isSearching ? undefined : toggleSearch}
            />
          }
          ListFooterComponent={
            !isSearching && !!discovery?.suggestedRunners.length ? (
              <SuggestedRunnersCard
                runners={discovery.suggestedRunners}
                followedIds={justFollowed}
                onPressRunner={openRunner}
                onFollow={(userId) => void follow(userId)}
              />
            ) : null
          }
          showsVerticalScrollIndicator={false}
          refreshControl={
            isSearching ? undefined : (
              <RefreshControl refreshing={isRefreshing} onRefresh={() => void refresh()} tintColor={AuroraColors.primary} />
            )
          }
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  search: { marginTop: Spacing.sm },
  content: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm },
  cards: { gap: Spacing.sm, marginBottom: Spacing.sm },
});
