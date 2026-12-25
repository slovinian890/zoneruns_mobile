/**
 * One of the runner's own runs: its map, its numbers and what it took. It can be
 * shared from here, made competitive for 24 hours, and deleted.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot from 'react-native-view-shot';

import { CompetitiveToggle } from '@/components/competitive-toggle';
import { RunPicture } from '@/components/feed/run-picture';
import { formatDuration } from '@/components/run/run-row';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Pressable } from '@/components/ui/pressable';
import { ScreenHeader } from '@/components/ui/screen-header';
import { SkeletonPage } from '@/components/ui/skeleton';
import { StatBlock } from '@/components/ui/stat-block';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { useExportResolution } from '@/hooks/use-export-resolution';
import { useRunCards } from '@/hooks/use-run-cards';
import { useToday } from '@/hooks/use-today';
import { isWithinCompetitiveWindow } from '@/services/competitiveRunService';
import { askForPremium } from '@/services/premiumRequest';
import { describeWhen, formatKm, formatPace, nameRun } from '@/services/runProgress';
import { deleteRun, getRun, intervalToSeconds } from '@/services/runsService';
import type { Run } from '@/services/supabase';
import { formatTiles } from '@/services/tiles';
import { showError, showSuccess } from '@/services/toast';

const MAP_HEIGHT = 340;

function useRun(runId: string | undefined) {
  /** Undefined while loading, null when it couldn't be loaded. */
  const [run, setRun] = useState<Run | null>();

  const load = useCallback(async () => {
    setRun(undefined);
    const { run: found } = runId ? await getRun(runId) : { run: undefined };
    setRun(found ?? null);
  }, [runId]);

  useEffect(() => {
    void load();
  }, [load]);

  return { run, load };
}

async function sharePicture(picture: ViewShot | null) {
  const uri = await picture?.capture?.();
  if (uri && (await Sharing.isAvailableAsync())) await Sharing.shareAsync(uri);
  else showError('This phone can’t share pictures');
}

export default function RunScreen() {
  const { runId } = useLocalSearchParams<{ runId: string }>();
  const router = useRouter();
  const today = useToday();
  const insets = useSafeAreaInsets();
  const { run, load } = useRun(runId);
  const { cards, forget } = useRunCards(useMemo(() => (runId ? [runId] : []), [runId]));
  const [isSharing, setIsSharing] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const picture = useRef<ViewShot>(null);
  const { onLayout: onPictureLayout, captureOptions } = useExportResolution();

  const card = runId ? cards[runId] : undefined;
  // The saved route is there right away. The tiles come with the card.
  const drawn = useMemo(() => {
    const route = run?.route_data?.coordinates?.map(({ longitude, latitude }): [number, number] => [longitude, latitude]);
    if (!route || route.length < 2) return null;
    return { route, center: null, tiles: card?.tiles ?? [] };
  }, [run, card]);

  const share = async () => {
    setIsSharing(true);
    try {
      await sharePicture(picture.current);
    } catch (error) {
      console.error('Error sharing a run:', error);
      showError('The run wasn’t shared', 'Try again in a moment.');
    }
    setIsSharing(false);
  };

  const remove = async () => {
    if (!run) return;
    setIsDeleting(true);
    const { success, error } = await deleteRun(run.id);
    setIsDeleting(false);
    if (!success) {
      showError('The run wasn’t deleted', error || 'Check your internet and try again.');
      return;
    }
    showSuccess('Run deleted');
    router.back();
  };

  const askToRemove = () =>
    Alert.alert('Delete this run?', 'You can’t get it back.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void remove() },
    ]);

  if (!run) {
    return (
      <ThemedView style={styles.container}>
        <ScreenHeader title="Run" onBack={() => router.back()} />
        {run === undefined ? (
          <SkeletonPage start="none" />
        ) : (
          <EmptyState
            icon="exclamationmark.triangle.fill"
            title="This run couldn’t be loaded"
            subtitle="Check your internet and try again."
            ctaLabel="Try again"
            onPressCta={() => void load()}
          />
        )}
      </ThemedView>
    );
  }

  const km = Number(run.distance_km) || 0;
  const seconds = intervalToSeconds(run.duration);
  const numbers = [
    km > 0 && { value: km.toFixed(2), label: 'km' },
    seconds > 0 && { value: formatDuration(seconds), label: 'time' },
    km > 0 && seconds > 0 && { value: formatPace(seconds / km), label: 'per km' },
  ].filter((stat) => stat !== false);
  const took = [
    card?.captured && `+${formatTiles(card.captured)}`,
    card?.weakened && `${card.weakened} weakened`,
    card?.cleared && `${card.cleared} cleared`,
  ].filter(Boolean);

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader
        title={nameRun(run.title, run.run_date)}
        onBack={() => router.back()}
        actions={[{ icon: 'square.and.arrow.up', onPress: () => void share(), accessibilityLabel: 'Share this run' }]}
      />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.lg }]}
        showsVerticalScrollIndicator={false}>
        <ThemedText type="body" variant="secondary">
          {describeWhen(run.run_date, run.run_time, today)}
        </ThemedText>

        <ViewShot ref={picture} options={captureOptions} onLayout={onPictureLayout} style={styles.card}>
          {drawn && <RunPicture card={drawn} trailColor={run.route_data?.trailColor} height={MAP_HEIGHT} />}
          <View style={styles.numbers}>
            {numbers.length > 0 ? (
              <StatBlock stats={numbers} />
            ) : (
              <ThemedText type="body" variant="secondary">No distance was recorded</ThemedText>
            )}
            {took.length > 0 && <ThemedText type="bodyBold" style={styles.took}>{took.join(' · ')}</ThemedText>}
            <ThemedText type="caption" variant="muted" style={styles.credit}>
              ZoneRuns{drawn && ' · © OpenFreeMap © OpenStreetMap'}
            </ThemedText>
          </View>
        </ViewShot>

        {isWithinCompetitiveWindow(run) && drawn && (
          <CompetitiveToggle
            run={run}
            // The run took tiles, gave them back, or has another group's name on it.
            onCounted={forget}
            onTeamChanged={forget}
            onOpenPaywall={() => askForPremium(router, 'competitive', { pick: run.run_date === today ? 'today' : undefined })}
          />
        )}

        <Button label={isSharing ? 'Preparing…' : km > 0 ? `Share ${formatKm(km)} km` : 'Share this run'} onPress={() => void share()} loading={isSharing} />
        <Pressable
          onPress={askToRemove}
          disabled={isDeleting}
          accessibilityRole="button"
          accessibilityState={{ busy: isDeleting }}
          style={({ pressed }) => [styles.remove, (pressed || isDeleting) && styles.dimmed]}>
          <ThemedText type="bodyBold" style={styles.removeText}>{isDeleting ? 'Deleting…' : 'Delete run'}</ThemedText>
        </Pressable>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: Spacing.md, paddingTop: Spacing.sm, gap: Spacing.md },
  card: { borderRadius: BorderRadius.large, overflow: 'hidden', backgroundColor: AuroraColors.bgElevated },
  numbers: { padding: Spacing.md, gap: Spacing.sm },
  took: { textAlign: 'center', color: AuroraColors.zoneMine },
  credit: { textAlign: 'center' },
  remove: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  removeText: { color: AuroraColors.danger },
  dimmed: { opacity: 0.6 },
});
