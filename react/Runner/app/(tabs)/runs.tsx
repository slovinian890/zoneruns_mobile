import { StyleSheet, View, TouchableOpacity, RefreshControl, Alert, Pressable } from 'react-native';
import { useState, useCallback, useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { useAmbientVariant } from '@/components/ambient-background';
import { EmptyState } from '@/components/ui/empty-state';
import { GlassCard } from '@/components/ui/glass-card';
import { MeltList } from '@/components/ui/melt-scroll';
import { ScreenHeader } from '@/components/ui/screen-header';
import { StatBlock } from '@/components/ui/stat-block';
import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import { HexTerritoryPreview } from '@/components/hex-territory-preview';
import { AuroraColors, Spacing } from '@/constants/theme';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useFocusEffect, useRouter } from 'expo-router';
import { getUserRuns, intervalToSeconds, deleteRun } from '@/services/runsService';
import { isCompetitiveRun } from '@/services/competitiveRunService';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import { Run } from '@/services/supabase';

const RUNS_CACHE_KEY = 'runs';

export default function RunsScreen() {
  const insets = useSafeAreaInsets();
  const usmerjevalnik = useRouter();
  const [teki, setTeki] = useState<Run[]>([]);
  const [nalaganje, setNalaganje] = useState(true);
  useAmbientVariant(nalaganje ? 'loading' : 'focus');
  const [osvezevanje, setOsvezevanje] = useState(false);

  // Paint whatever we last fetched instantly, before the real fetch below
  // even starts — avoids a blocking spinner on cold start / first visit.
  useEffect(() => {
    getCachedJSON<Run[]>(RUNS_CACHE_KEY).then((cached) => {
      if (cached) {
        setTeki(cached);
        setNalaganje(false);
      }
    });
  }, []);

  useFocusEffect(
    useCallback(() => {
      naloziTeke();
    }, [])
  );

  const naloziTeke = async () => {
    try {
      const rezultat = await getUserRuns();
      setTeki(rezultat.data);
      setCachedJSON(RUNS_CACHE_KEY, rezultat.data);
    } catch (napaka) {
      console.error('Error loading runs:', napaka);
    } finally {
      setNalaganje(false);
      setOsvezevanje(false);
    }
  };

  const osveziPodatke = () => {
    setOsvezevanje(true);
    naloziTeke();
  };

  const izbrisiTek = async (tekId: string) => {
    const rezultat = await deleteRun(tekId);
    if (rezultat.success) {
      setTeki((prej) => prej.filter((t) => t.id !== tekId));
    }
  };

  const mesecOznaka = new Date().toLocaleDateString('en-US', { month: 'long' }).toUpperCase();
  const skupnaRazdalja = teki.reduce((vsota, t) => vsota + Number(t.distance_km || 0), 0).toFixed(1);
  const stevilkaTekov = `${teki.length} ${teki.length === 1 ? 'run' : 'runs'}`;

  const oblikujTrajanje = (interval: string | null): string => {
    if (!interval) return '0:00';
    const sekunde = intervalToSeconds(interval);
    const ure = Math.floor(sekunde / 3600);
    const minute = Math.floor((sekunde % 3600) / 60);
    const sek = sekunde % 60;
    if (ure > 0) {
      return `${ure}:${minute.toString().padStart(2, '0')}:${sek.toString().padStart(2, '0')}`;
    }
    return `${minute}:${sek.toString().padStart(2, '0')}`;
  };

  const izrisiTek = ({ item }: { item: Run }) => {
    const datumVrstica = new Date(item.run_date)
      .toLocaleDateString('en-US', { weekday: 'short', day: 'numeric', month: 'short' })
      .toUpperCase()
      .replace(/\.$/, '');
    const uraVrstica =
      item.run_time ??
      new Date(item.created_at).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });

    const imaPot = (item.route_data?.coordinates?.length ?? 0) > 1;
    const tekmovalni = isCompetitiveRun(item);
    const odpriTek = () => usmerjevalnik.push(`/replay?runId=${item.id}`);

    return (
      // Not an accessibility element itself: that would swallow the delete and map buttons inside it.
      <Pressable accessible={false} disabled={!imaPot} onPress={odpriTek}>
        <GlassCard style={styles.runCard}>
          <View style={styles.runHeader}>
            <View style={{ flex: 1 }}>
              <ThemedText type="caption" variant="muted" style={styles.dateLine}>
                {datumVrstica} · {uraVrstica}
              </ThemedText>
              <ThemedText type="h3">{item.title || 'Run'}</ThemedText>
            </View>
            {item.calories ? (
              <View style={styles.badge}>
                <IconSymbol name="flame.fill" size={12} color={AuroraColors.onPrimary} />
                <ThemedText type="caption" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary} style={styles.badgeText}>
                  {item.calories} cal
                </ThemedText>
              </View>
            ) : null}
            <TouchableOpacity
              onPress={() =>
                Alert.alert('Delete run', 'Are you sure?', [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => izbrisiTek(item.id) },
                ])
              }
              hitSlop={8}
              style={styles.deleteButton}>
              <IconSymbol name="trash" size={16} color={AuroraColors.textFaint} />
            </TouchableOpacity>
          </View>

          {item.route_data && imaPot && (
            <TouchableOpacity
              style={styles.mapPreviewWrap}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={tekmovalni ? 'Open competitive run' : 'Open run'}
              onPress={odpriTek}>
              <HexTerritoryPreview route={item.route_data} trailColor={item.route_data.trailColor} seed={item.id} claimed={tekmovalni} />
              {tekmovalni && (
                <View style={styles.competitiveBadge}>
                  <IconSymbol name="trophy.fill" size={11} color={AuroraColors.zoneMine} />
                  <ThemedText type="caption" lightColor={AuroraColors.zoneMine} darkColor={AuroraColors.zoneMine}>
                    Competitive
                  </ThemedText>
                </View>
              )}
              <View style={styles.replayBadge}>
                <IconSymbol name="play.fill" size={12} color={AuroraColors.text} />
              </View>
            </TouchableOpacity>
          )}

          <StatBlock
            stats={[
              { value: Number(item.distance_km).toFixed(2), label: 'km' },
              { value: oblikujTrajanje(item.duration), label: 'time' },
              { value: item.pace ?? '0:00', label: 'pace/km' },
            ]}
          />

          {(item.elevation_m ?? 0) > 0 && (
            <View style={styles.extraStats}>
              <View style={styles.extraStatItem}>
                <IconSymbol name="arrow.up.right" size={14} color={AuroraColors.primary} />
                <ThemedText type="caption" variant="muted">
                  {item.elevation_m}m elevation
                </ThemedText>
              </View>
            </View>
          )}

          {item.notes && (
            <ThemedText type="bodySmall" variant="muted" style={styles.notes}>
              {item.notes}
            </ThemedText>
          )}
        </GlassCard>
      </Pressable>
    );
  };

  if (nalaganje) {
    return (
      <ThemedView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ThemedText type="body" variant="secondary">
            Loading...
          </ThemedText>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader
        title="My Runs"
        subtitle={`${mesecOznaka} · ${skupnaRazdalja} KM · ${stevilkaTekov}`}
        actions={[{ icon: 'chart.line.uptrend.xyaxis', onPress: () => usmerjevalnik.push('/analytics'), accessibilityLabel: 'Analytics' }]}
      />

      {teki.length === 0 ? (
        <EmptyState icon="figure.run" title="No runs yet" subtitle="Go to the Run tab and start tracking!" />
      ) : (
        <MeltList
          data={teki}
          renderItem={izrisiTek}
          initialNumToRender={3}
          maxToRenderPerBatch={3}
          windowSize={5}
          keyExtractor={(element) => element.id}
          contentContainerStyle={[styles.runsList, { paddingBottom: TAB_BAR_HEIGHT + insets.bottom + Spacing.lg }]}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={osvezevanje} onRefresh={osveziPodatke} tintColor={AuroraColors.primary} />}
        />
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  runsList: {
    padding: Spacing.md,
  },
  runCard: {
    marginBottom: Spacing.sm,
  },
  runHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Spacing.xs,
    marginBottom: Spacing.sm,
  },
  dateLine: {
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: Spacing.sm,
    paddingVertical: 4,
    borderRadius: 9999,
    backgroundColor: AuroraColors.primary,
  },
  badgeText: {
    fontWeight: '700',
  },
  deleteButton: {
    padding: Spacing.xs,
  },
  mapPreviewWrap: {
    marginBottom: Spacing.md,
    position: 'relative',
  },
  competitiveBadge: {
    position: 'absolute',
    left: Spacing.sm,
    bottom: Spacing.sm,
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: Spacing.sm,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  replayBadge: {
    position: 'absolute',
    right: Spacing.sm,
    bottom: Spacing.sm,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  extraStats: {
    flexDirection: 'row',
    gap: Spacing.md,
    marginTop: Spacing.sm,
  },
  extraStatItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  notes: {
    marginTop: Spacing.sm,
    fontStyle: 'italic',
  },
});
