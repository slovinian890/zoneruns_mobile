import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HEAT_STEPS, RunHeatMap } from '@/components/profile/run-heat-map';
import { ThemedText } from '@/components/themed-text';
import { EmptyState } from '@/components/ui/empty-state';
import { ScreenHeader } from '@/components/ui/screen-header';
import { AuroraColors, Spacing } from '@/constants/theme';
import { getMyRunHeat, type HeatTile } from '@/services/profileCardService';

/** get_my_run_heat() sends no more than this. */
const MAX_TILES = 3000;

type HeatState = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; tiles: HeatTile[] };

export default function RunHeatScreen() {
  const router = useRouter();
  const [state, setState] = useState<HeatState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    getMyRunHeat().then((tiles) => {
      if (isCurrent) setState(tiles ? { status: 'ready', tiles } : { status: 'failed' });
    });
    return () => {
      isCurrent = false;
    };
  }, [attempt]);

  const retry = () => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  };
  const showFailed = useCallback(() => setState({ status: 'failed' }), []);

  return (
    <View style={styles.screen}>
      <ScreenHeader title="Where you run most" onBack={() => router.back()} />

      {state.status === 'loading' && (
        <View style={styles.loading}>
          <ActivityIndicator color={AuroraColors.text} accessibilityLabel="Loading your map" />
        </View>
      )}
      {state.status === 'failed' && (
        <EmptyState
          icon="map.fill"
          title="Couldn't load your map"
          subtitle="Check your connection and try again."
          ctaLabel="Try again"
          onPressCta={retry}
        />
      )}
      {state.status === 'ready' && state.tiles.length === 0 && (
        <EmptyState icon="map.fill" title="Nothing here yet" subtitle="Finish a run and its tiles show up on this map." />
      )}
      {state.status === 'ready' && state.tiles.length > 0 && (
        <>
          <RunHeatMap tiles={state.tiles} onFailed={showFailed} />
          <HeatSummary tiles={state.tiles} />
        </>
      )}
    </View>
  );
}

function HeatSummary({ tiles }: { tiles: HeatTile[] }) {
  const insets = useSafeAreaInsets();
  const count = tiles.length >= MAX_TILES ? `${MAX_TILES}+` : String(tiles.length);
  const topRuns = Math.max(...tiles.map(([, , runs]) => runs));

  return (
    <View style={[styles.card, { paddingBottom: insets.bottom + Spacing.md }]}>
      <ThemedText type="bodyBold">
        {`You ran through ${count} ${tiles.length === 1 ? 'tile' : 'tiles'}`}
      </ThemedText>
      <ThemedText type="bodySmall" variant="secondary">
        {`Your top tile: ${topRuns} ${topRuns === 1 ? 'run' : 'runs'}`}
      </ThemedText>

      <ThemedText type="bodySmall" variant="secondary">
        Only you can see this map.
      </ThemedText>

      <View
        style={styles.legend}
        accessible
        accessibilityLabel="Brighter tiles are the ones you ran through more often">
        <ThemedText type="caption" variant="secondary">
          Runs
        </ThemedText>
        {HEAT_STEPS.map(({ label, opacity }) => (
          <View key={label} style={styles.legendStep}>
            <View style={styles.swatch}>
              <View style={[StyleSheet.absoluteFill, styles.swatchFill, { opacity }]} />
            </View>
            <ThemedText type="caption" variant="secondary">
              {label}
            </ThemedText>
          </View>
        ))}
      </View>
      <ThemedText type="caption" variant="secondary" style={styles.credit}>
        Map © OpenStreetMap contributors
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: { padding: Spacing.md, gap: 2, backgroundColor: AuroraColors.surfaceSolid },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.sm },
  credit: { marginTop: Spacing.sm },
  legendStep: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
  swatch: { width: 16, height: 16, borderRadius: 4, overflow: 'hidden', backgroundColor: AuroraColors.mapBase },
  swatchFill: { backgroundColor: AuroraColors.zoneMine },
});
