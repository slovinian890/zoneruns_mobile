import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAmbientVariant } from '@/components/ambient-background';
import { RunnerAvatar, RunnerName } from '@/components/runner-look';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { EmptyState } from '@/components/ui/empty-state';
import { listRowDividerStyle } from '@/components/ui/list-row';
import { Pressable } from '@/components/ui/pressable';
import { ScreenHeader } from '@/components/ui/screen-header';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { SkeletonRows } from '@/components/ui/skeleton';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { getCurrentUser } from '@/services/authService';
import { getMyGroups } from '@/services/groupsService';
import { getTileBoard, type TileBoardEntry } from '@/services/leaderboardService';
import { formatTileChange, formatTiles } from '@/services/tiles';

type Of = 'runners' | 'groups';
type Period = 'all-time' | 'week';
type BoardKey = `${Of}/${Period}`;

const PLACE_COLORS: Record<number, string> = { 1: '#F3D065', 2: '#E3E7ED', 3: '#E3A368' };

interface BoardRowProps {
  entry: TileBoardEntry;
  isGroup: boolean;
  isMine: boolean;
  /** Won minus lost, instead of what's held. */
  isChange: boolean;
  onPress: () => void;
}

function BoardRow({ entry, isGroup, isMine, isChange, onPress }: BoardRowProps) {
  const { id, name, rank, tiles, memberCount } = entry;
  const isLoss = isChange && tiles < 0;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, isMine && styles.mine, pressed && styles.pressed]}>
      <ThemedText type="bodyBold" style={[styles.place, { color: PLACE_COLORS[rank] ?? AuroraColors.textMuted }]}>{rank}</ThemedText>
      {isGroup ? (
        <View style={[styles.groupMark, { backgroundColor: entry.color ?? AuroraColors.chromeRaised }]}>
          <ThemedText type="bodyBold" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary}>
            {name.charAt(0).toUpperCase()}
          </ThemedText>
        </View>
      ) : (
        <RunnerAvatar userId={id} uri={entry.avatarUrl} size={40} />
      )}
      <View style={styles.names}>
        {isGroup ? (
          <>
            <ThemedText type="bodyBold" numberOfLines={1}>{name}</ThemedText>
            <ThemedText type="bodySmall" variant="secondary">{memberCount} {memberCount === 1 ? 'member' : 'members'}</ThemedText>
          </>
        ) : (
          <RunnerName userId={id} type="bodyBold">{isMine ? 'You' : name}</RunnerName>
        )}
      </View>
      <ThemedText type="bodyBold" style={[styles.tiles, isLoss && styles.loss]}>
        {isChange ? formatTileChange(tiles) : formatTiles(tiles)}
      </ThemedText>
    </Pressable>
  );
}

export default function LeaderboardScreen() {
  useAmbientVariant('default');
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [of, setOf] = useState<Of>('runners');
  const [period, setPeriod] = useState<Period>('all-time');
  /** A board that couldn't be loaded is null. */
  const [boards, setBoards] = useState<Partial<Record<BoardKey, TileBoardEntry[] | null>>>({});
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const board = boards[`${of}/${period}`];

  const load = useCallback(async () => {
    const show = async (key: BoardKey, options: Parameters<typeof getTileBoard>[0]) => {
      const entries = await getTileBoard(options);
      setBoards((known) => ({ ...known, [key]: entries ?? known[key] ?? null }));
    };
    const loadMine = async () => {
      const [user, { groups }] = await Promise.all([getCurrentUser(), getMyGroups()]);
      setMine(new Set([user?.id ?? '', ...(groups ?? []).map(({ id }) => id)]));
    };
    await Promise.all([
      loadMine(),
      show('runners/all-time', { of: 'runners', period: 'all-time' }),
      show('runners/week', { of: 'runners', period: 'week' }),
      show('groups/all-time', { of: 'groups', period: 'all-time' }),
      show('groups/week', { of: 'groups', period: 'week' }),
    ]);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const refresh = async () => {
    setIsRefreshing(true);
    await load();
    setIsRefreshing(false);
  };

  const openEntry = (id: string) =>
    of === 'groups'
      ? router.push({ pathname: '/group-detail', params: { groupId: id } })
      : router.push({ pathname: '/user-profile', params: { userId: id } });

  const emptyTitle = of === 'runners' ? 'Nobody has a tile yet' : 'No public group has a tile yet';

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader title="Ranks" onBack={() => router.back()}>
        <SegmentedControl
          segments={[
            { key: 'runners', label: 'Runners' },
            { key: 'groups', label: 'Groups' },
          ]}
          value={of}
          onChange={(key) => setOf(key as Of)}
          style={styles.switch}
        />
        <SegmentedControl
          segments={[
            { key: 'all-time', label: 'All time' },
            { key: 'week', label: 'This week' },
          ]}
          value={period}
          onChange={(key) => setPeriod(key as Period)}
          style={styles.switch}
        />
      </ScreenHeader>

      {board === undefined ? (
        <SkeletonRows hasEnd />
      ) : board === null ? (
        <EmptyState
          icon="exclamationmark.triangle.fill"
          title="The ranks couldn’t be loaded"
          subtitle="Check your internet and try again."
          ctaLabel="Try again"
          onPressCta={() => void load()}
        />
      ) : board.length === 0 ? (
        <EmptyState
          icon="hexagon.fill"
          title={period === 'week' ? 'No tiles taken this week' : emptyTitle}
          subtitle="Take one on a competitive run and you’re first."
        />
      ) : (
        <FlatList
          data={board}
          keyExtractor={({ id }) => id}
          renderItem={({ item }) => (
            <BoardRow
              entry={item}
              isGroup={of === 'groups'}
              isMine={mine.has(item.id)}
              isChange={period === 'week'}
              onPress={() => openEntry(item.id)}
            />
          )}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + Spacing.lg }]}
          ItemSeparatorComponent={() => <View style={listRowDividerStyle} />}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => void refresh()} tintColor={AuroraColors.primary} />}
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  switch: { marginTop: Spacing.sm },
  list: { paddingHorizontal: Spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2, paddingVertical: Spacing.sm },
  mine: {
    marginHorizontal: -Spacing.sm,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.card,
    backgroundColor: AuroraColors.primarySoft,
  },
  pressed: { opacity: 0.6 },
  place: { minWidth: 24, textAlign: 'center', fontSize: 17, fontVariant: ['tabular-nums'] },
  groupMark: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  names: { flex: 1 },
  tiles: { fontVariant: ['tabular-nums'] },
  loss: { color: AuroraColors.danger },
});
