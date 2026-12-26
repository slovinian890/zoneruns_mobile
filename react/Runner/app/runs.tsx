import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAmbientVariant } from '@/components/ambient-background';
import { RunRow } from '@/components/run/run-row';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { EmptyState } from '@/components/ui/empty-state';
import { GlassCard } from '@/components/ui/glass-card';
import { ScreenHeader } from '@/components/ui/screen-header';
import { SearchBar } from '@/components/ui/search-bar';
import { SkeletonPage } from '@/components/ui/skeleton';
import { AuroraColors, Spacing } from '@/constants/theme';
import { useMyProgress } from '@/hooks/use-my-progress';
import { usePendingRuns } from '@/hooks/use-pending-runs';
import { useRunCards } from '@/hooks/use-run-cards';
import { useToday } from '@/hooks/use-today';
import {
  compareWithLastMonth,
  describeWeek,
  formatKm,
  getMonthSoFar,
  getWeekRuns,
  groupByWeek,
  monthName,
  nameRun,
  type RunSummary,
} from '@/services/runProgress';
import type { PendingRun } from '@/services/pendingRuns';
import type { RunCard } from '@/services/supabase';
import { uploadPendingRuns } from '@/services/runUpload';

/** How many more runs get their picture and tiles each time the end of the list comes near. */
const PAGE = 30;

const NO_RUNS: RunSummary[] = [];

interface MonthCardProps {
  runs: RunSummary[];
  cards: Record<string, RunCard>;
  today: string;
}

function MonthCard({ runs, cards, today }: MonthCardProps) {
  const month = useMemo(() => getMonthSoFar(runs, today), [runs, today]);
  // Until every competitive run has its count, the sum would be too low.
  const competitive = month.runs.filter((run) => run.territory_claims?.length);
  const newTiles = competitive.every((run) => cards[run.id])
    ? competitive.reduce((sum, run) => sum + cards[run.id].captured, 0)
    : 0;
  const runWord = month.runs.length === 1 ? 'run' : 'runs';
  // A month without distance starts with its runs, not with a big zero.
  const hasKm = month.km > 0;
  const facts = [
    hasKm && `${month.runs.length} ${runWord}`,
    newTiles > 0 && `${newTiles.toLocaleString('en-US')} new ${newTiles === 1 ? 'tile' : 'tiles'}`,
  ].filter(Boolean);

  return (
    <GlassCard style={styles.month}>
      <ThemedText type="bodySmall" variant="secondary">{monthName(today)}</ThemedText>
      <View style={styles.monthNumbers}>
        <ThemedText style={styles.monthKm}>{hasKm ? formatKm(month.km) : month.runs.length}</ThemedText>
        <ThemedText type="body" variant="secondary">{hasKm ? 'km' : runWord}</ThemedText>
        <ThemedText type="body" variant="secondary" style={styles.monthFacts}>{facts.join(' · ')}</ThemedText>
      </View>
      {month.km + month.lastMonthKm > 0 && (
        <ThemedText type="bodySmall" variant="secondary">{compareWithLastMonth(month, today)}</ThemedText>
      )}
    </GlassCard>
  );
}

const toCard = ({ route_data, distance_km, duration, pace, run_date, run_time }: PendingRun): RunCard => ({
  route: route_data?.coordinates.map(({ latitude, longitude }) => [longitude, latitude]) ?? null,
  center: null,
  tiles: [],
  captured: 0,
  weakened: 0,
  cleared: 0,
  rankRuns: null,
  groupName: null,
  run: { distance_km, duration: duration ?? null, pace: pace ?? null, run_date, run_time: run_time ?? null, trail_color: route_data?.trailColor },
});

/** The runs that are still only on this phone. */
function WaitingRuns({ runs, today }: { runs: PendingRun[]; today: string }) {
  const rows = useMemo(
    () =>
      runs.map((run) => ({
        card: toCard(run),
        run: { ...run, title: run.title ?? null, run_time: run.run_time ?? null, duration: run.duration ?? null },
      })),
    [runs],
  );
  return (
    <View>
      <ThemedText type="bodySmall" variant="secondary" style={styles.week} accessibilityRole="header">
        On this phone
      </ThemedText>
      <ThemedText type="bodySmall" variant="secondary" style={styles.waitingHint}>
        {runs.length === 1 ? 'It uploads' : 'They upload'} by {runs.length === 1 ? 'itself' : 'themselves'} when you’re online.
      </ThemedText>
      {rows.map(({ run, card }) => <RunRow key={run.id} run={run} card={card} today={today} />)}
    </View>
  );
}

/** Every run you've made, newest first, or only those of the week the chart on Profile asks for. */
export default function RunsScreen() {
  useAmbientVariant('focus');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const today = useToday();

  const { week: askedWeek } = useLocalSearchParams<{ week?: string }>();
  // A link from outside the app can hold anything.
  const week = askedWeek && !Number.isNaN(Date.parse(`${askedWeek}T00:00:00Z`)) ? askedWeek : null;

  const { progress, hasFailed, reload } = useMyProgress();
  const waiting = usePendingRuns(reload);
  // Offline there may be nothing to show but the runs that wait.
  const runs = progress?.runs ?? (waiting.length > 0 ? NO_RUNS : undefined);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [search, setSearch] = useState('');
  const [pictures, setPictures] = useState(PAGE);

  const found = useMemo(() => {
    const words = search.trim().toLowerCase();
    const listed = week ? getWeekRuns(runs ?? NO_RUNS, week) : (runs ?? NO_RUNS);
    if (!words) return listed;
    return listed.filter((run) => nameRun(run.title, run.run_date).toLowerCase().includes(words));
  }, [runs, week, search]);
  const weeks = useMemo(() => groupByWeek(found, today), [found, today]);
  const { cards, forget } = useRunCards(useMemo(() => found.slice(0, pictures).map((run) => run.id), [found, pictures]));

  // Coming back from a run that has just been made competitive, its tiles have changed.
  useFocusEffect(forget);

  const refresh = async () => {
    setIsRefreshing(true);
    forget();
    await uploadPendingRuns();
    await reload();
    setIsRefreshing(false);
  };

  const openRun = useCallback((runId: string) => router.push({ pathname: '/replay', params: { runId } }), [router]);

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader
        title={week ? describeWeek(week, today) : 'Runs'}
        onBack={() => router.back()}
        actions={[
          { icon: 'chart.line.uptrend.xyaxis', onPress: () => router.push('/analytics'), accessibilityLabel: 'Analytics' },
          {
            icon: isSearching ? 'xmark' : 'magnifyingglass',
            onPress: () => {
              setIsSearching(!isSearching);
              setSearch('');
            },
            accessibilityLabel: isSearching ? 'Close search' : 'Search your runs',
          },
        ]}>
        {isSearching && (
          <SearchBar value={search} onChangeText={setSearch} onSearch={setSearch} placeholder="Search your runs" autoFocus style={styles.search} />
        )}
      </ScreenHeader>

      {!runs ? (
        hasFailed ? (
          <EmptyState icon="exclamationmark.triangle.fill" title="Your runs couldn’t be loaded" subtitle="Check your internet and try again." ctaLabel="Try again" onPressCta={() => void reload()} />
        ) : (
          <SkeletonPage />
        )
      ) : runs.length === 0 && waiting.length === 0 ? (
        <EmptyState icon="figure.run" title="No runs yet" subtitle="Your first run shows up here." ctaLabel="Start a run" onPressCta={() => router.dismissTo('/(tabs)')} />
      ) : (
        <SectionList
          sections={weeks}
          keyExtractor={(run) => run.id}
          renderItem={({ item }) => <RunRow run={item} card={cards[item.id]} today={today} onOpen={openRun} />}
          renderSectionHeader={({ section }) =>
            // The title of the page says it already.
            week ? null : (
              <ThemedText type="bodySmall" variant="secondary" style={styles.week} accessibilityRole="header">
                {section.title}
              </ThemedText>
            )
          }
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={
            search.trim() || week ? null : (
              <>
                {runs.length > 0 && <MonthCard runs={runs} cards={cards} today={today} />}
                {waiting.length > 0 && <WaitingRuns runs={waiting} today={today} />}
              </>
            )
          }
          ListEmptyComponent={
            search.trim() ? (
              <ThemedText type="body" variant="secondary" style={styles.nothing}>No run has that in its name.</ThemedText>
            ) : null
          }
          onEndReached={() => setPictures((shown) => Math.min(shown + PAGE, Math.max(shown, found.length)))}
          onEndReachedThreshold={1}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.lg }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => void refresh()} tintColor={AuroraColors.primary} />}
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  search: { marginTop: Spacing.sm },
  month: { marginHorizontal: Spacing.md, marginTop: Spacing.sm },
  monthNumbers: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  monthKm: { fontSize: 38, lineHeight: 46, fontWeight: '700', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  monthFacts: { marginLeft: 'auto' },
  week: { marginTop: Spacing.md, marginBottom: 2, marginHorizontal: Spacing.md, fontWeight: '600' },
  waitingHint: { marginHorizontal: Spacing.md },
  nothing: { textAlign: 'center', padding: Spacing.xl },
});
