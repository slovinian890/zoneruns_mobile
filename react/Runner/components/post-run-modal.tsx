import { StyleSheet, View, ScrollView, TextInput, TouchableOpacity, Modal, Alert, Switch } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { AuroraColors, Colors, Spacing, BorderRadius } from '@/constants/theme';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { HexTerritoryPreview } from '@/components/hex-territory-preview';
import { StatBlock } from '@/components/ui/stat-block';
import { useExportResolution } from '@/hooks/use-export-resolution';
import { createPost } from '@/services/socialService';
import { ClaimTerritoryResult, Run, RouteData } from '@/services/supabase';
import { intervalToSeconds, calculatePace } from '@/services/runsService';
import { formatArea, distanceMeters, territoryResultMessage, hasClaimedToday } from '@/services/territoryService';
import { besedaZaKovance } from '@/services/coinsService';
import { getPlaceLabel } from '@/services/notificationsService';
import { getCurrentUser } from '@/services/authService';
import type { PendingWatchRun, HealthRunUploadBody } from '@/services/healthImport/types';
import { decideDefaultClaimChoice } from '@/services/healthImport/convert';
import { updateQueuedRun, removeFromQueue, markHandled } from '@/services/healthImport/queue';
import { uploadHealthRun } from '@/services/healthImport/upload';

// ============================================
// RunSummary — the shared display shape a just-finished phone run and a
// queued watch run both get mapped into, so the summary card below reads
// from one consistent shape regardless of where the run came from.
// ============================================

interface RunSummary {
  /** Run id for a saved phone run; the HKWorkout UUID for a not-yet-posted watch run. */
  id: string;
  title: string;
  distanceKm: number;
  durationSec: number;
  pace: string;
  route: RouteData | null;
  avgHr?: number | null;
  maxHr?: number | null;
  elevationM?: number | null;
  /** e.g. "Apple Watch Series 9" — null for a phone run. */
  recordedOn?: string | null;
}

function runToSummary(run: Run): RunSummary {
  return {
    id: run.id,
    // Deliberately NOT falling back to "Run on <date>" here, unlike
    // obdelajObjavo's own createPost title below — the card originally
    // rendered (run.title || '').toUpperCase(), i.e. blank for a null
    // title, and that exact (if odd) behavior must not change.
    title: run.title ?? '',
    distanceKm: run.distance_km,
    durationSec: intervalToSeconds(run.duration),
    pace: run.pace ?? '0:00',
    route: run.route_data,
    avgHr: run.avg_heart_rate,
    maxHr: run.max_heart_rate,
    elevationM: run.elevation_m,
    recordedOn: null,
  };
}

function pendingToSummary(p: PendingWatchRun): RunSummary {
  const distanceKm = Math.round(((p.distanceM ?? 0) / 1000) * 100) / 100;
  return {
    id: p.workoutUuid,
    title: `Run – ${new Date(p.startedAtUtc).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}`,
    distanceKm,
    durationSec: p.durationSec,
    pace: calculatePace(distanceKm, p.durationSec),
    route: p.points.length > 1 ? { coordinates: p.points.map((pt) => ({ latitude: pt.lat, longitude: pt.lon })) } : null,
    avgHr: p.avgHr,
    maxHr: p.maxHr,
    elevationM: p.elevationGainM,
    recordedOn: p.deviceName || p.sourceName || 'Apple Watch',
  };
}

/** Mirrors the original inline oblikujTrajanje exactly — total-minutes:seconds, not H:MM:SS (a 90-minute run reads "90:00"). */
function formatDurationLabel(totalSeconds: number): string {
  const minute = Math.floor(totalSeconds / 60);
  const sek = Math.floor(totalSeconds % 60);
  return `${minute}:${sek.toString().padStart(2, '0')}`;
}

/** Client-side mirror of supabase/functions/_shared/importRun.ts's localDateAndTime (date part only) — needed to ask has_claimed_on about the run's own local day, not "today" on the device. */
function localRunDateYmd(startedAtUtc: string, utcOffsetSeconds: number): string {
  const shifted = new Date(new Date(startedAtUtc).getTime() + utcOffsetSeconds * 1000);
  return shifted.toISOString().slice(0, 10);
}

// ============================================
// Props — a discriminated union so the existing phone call site
// (app/(tabs)/index.tsx, which never passes `mode`) needs no changes.
// ============================================

interface PhoneModeProps {
  mode?: 'phone';
  visible: boolean;
  run: Run | null;
  territoryResult: ClaimTerritoryResult | null;
  coinsEarned?: number;
  onClose: () => void;
  onPost: () => void;
}

interface WatchModeProps {
  mode: 'watch';
  visible: boolean;
  /** The oldest unhandled queued run — see services/healthImport/queue.ts's oldestFirst. */
  pending: PendingWatchRun | null;
  /** For the "1 of 3" footer. */
  queuePosition: { index: number; total: number };
  /** Called once the run has been successfully posted (claimed, not claimed, declined, duplicate, or already-imported) — the caller advances to the next queued run or closes. */
  onPosted: () => void;
  /** Called once the run has been discarded and removed from the queue. */
  onDiscarded: () => void;
  /** "Later" / closing any other way — the run stays in the queue untouched. */
  onLater: () => void;
}

type PostRunModalProps = PhoneModeProps | WatchModeProps;

export default function PostRunModal(props: PostRunModalProps) {
  const isWatchMode = props.mode === 'watch';
  const barvnaShema = useColorScheme();
  const barve = Colors[barvnaShema ?? 'light'];
  const usmerjevalnik = useRouter();
  const insets = useSafeAreaInsets();
  const [opis, setOpis] = useState('');
  const [objavljanje, setObjavljanje] = useState(false);
  const [deljenje, setDeljenje] = useState(false);
  const kartcaRef = useRef<ViewShot>(null);
  const { onLayout: onLayoutKartice, captureOptions } = useExportResolution();

  // ── Watch-mode-only state. Declared unconditionally (rules of hooks) —
  // every effect/handler below checks `isWatchMode` itself and no-ops for
  // phone mode, so none of this changes phone-mode behavior at all. ──
  const [claimChoice, setClaimChoice] = useState(true);
  const [alreadyClaimedToday, setAlreadyClaimedToday] = useState<boolean | null>(null);
  const [discarding, setDiscarding] = useState(false);

  const watchKey = props.mode === 'watch' ? (props.pending?.workoutUuid ?? null) : null;

  // Loads this queued run's saved caption/choice when it becomes the
  // active one (switching between queued runs, or the modal reopening on
  // a later app launch). Phone mode's `opis` lifecycle is untouched —
  // this effect's body is a no-op whenever mode isn't 'watch'.
  useEffect(() => {
    if (props.mode === 'watch') {
      setOpis(props.pending?.description ?? '');
      setClaimChoice(props.pending?.claimTerritory ?? true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchKey]);

  // Whether territory was already claimed on THIS run's own local day —
  // needed for decideDefaultClaimChoice's "Already claimed today" case.
  // Defaults to null ("still checking") while in flight; the claim-choice
  // toggle stays conservatively disabled until this resolves.
  useEffect(() => {
    if (props.mode !== 'watch' || !props.pending) {
      setAlreadyClaimedToday(null);
      return;
    }
    let cancelled = false;
    setAlreadyClaimedToday(null);
    const localDate = localRunDateYmd(props.pending.startedAtUtc, props.pending.utcOffsetSeconds);
    hasClaimedToday(localDate)
      .then((v) => {
        if (!cancelled) setAlreadyClaimedToday(v);
      })
      .catch(() => {
        if (!cancelled) setAlreadyClaimedToday(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchKey]);

  const pending = props.mode === 'watch' ? props.pending : null;

  const gapMeters =
    pending && pending.points.length >= 2
      ? distanceMeters(
          { latitude: pending.points[0].lat, longitude: pending.points[0].lon },
          { latitude: pending.points[pending.points.length - 1].lat, longitude: pending.points[pending.points.length - 1].lon },
        )
      : null;

  const claimDefault = pending
    ? decideDefaultClaimChoice({
        gapMeters,
        startedAtUtc: pending.startedAtUtc,
        nowUtc: new Date().toISOString(),
        // Conservative while the already-claimed-today check is still in
        // flight (null) — never offer Yes before we actually know.
        alreadyClaimedToday: alreadyClaimedToday ?? true,
      })
    : null;
  const claimDisabled = !!claimDefault?.disabledReason;
  const effectiveClaimChoice = claimDisabled ? false : claimChoice;

  const setOpisInQueue = (text: string) => {
    setOpis(text);
    if (pending) {
      const workoutUuid = pending.workoutUuid;
      void getCurrentUser()
        .then((user) => user && updateQueuedRun(user.id, workoutUuid, { description: text }))
        .catch(() => {});
    }
  };

  const setClaimChoiceInQueue = async (value: boolean) => {
    setClaimChoice(value);
    if (pending) {
      const user = await getCurrentUser();
      if (user) await updateQueuedRun(user.id, pending.workoutUuid, { claimTerritory: value });
    }
  };

  // Post the run to the Feed – sends the run data together with the caption to the server
  const obdelajObjavo = async () => {
    if (props.mode === 'watch' || !props.run) return;
    const run = props.run;

    if (!opis.trim()) {
      Alert.alert('Error', 'Please add a caption');
      return;
    }

    setObjavljanje(true);

    const rezultat = await createPost({
      type: 'run',
      title: run.title || `Run on ${new Date(run.run_date).toLocaleDateString()}`,
      content: opis.trim(),
      run_id: run.id,
    });

    if (rezultat.success) {
      setOpis('');
      props.onPost();
      props.onClose();
      Alert.alert('Success', 'Run posted to feed!');
    } else {
      Alert.alert('Error', rezultat.error || 'Failed to post run');
    }
    setObjavljanje(false);
  };

  // Uploads a queued watch run to import-health-run with the user's
  // caption + territory choice, then shows the exact same result copy a
  // phone run's claim would (territoryResultMessage) before advancing.
  // Nothing is saved or claimed until this runs — see the brief's "Nothing
  // is uploaded or claimed until the user presses Post".
  const objaviTekIzUre = async () => {
    if (props.mode !== 'watch' || !pending) return;

    const uporabnik = await getCurrentUser();
    if (!uporabnik) {
      Alert.alert('Error', 'Please sign in to post this run');
      return;
    }

    setObjavljanje(true);
    try {
      const prviPremik = pending.points[0] ? { latitude: pending.points[0].lat, longitude: pending.points[0].lon } : null;
      // Best-effort, same as the phone flow's own getPlaceLabel call — a
      // failure here just means no place name rides along, never blocks.
      const krajZasega = await getPlaceLabel(prviPremik).catch(() => null);

      const telo: HealthRunUploadBody = {
        workoutUuid: pending.workoutUuid,
        startedAtUtc: pending.startedAtUtc,
        endedAtUtc: pending.endedAtUtc,
        utcOffsetSeconds: pending.utcOffsetSeconds,
        durationSec: pending.durationSec,
        distanceM: pending.distanceM,
        avgHr: pending.avgHr,
        maxHr: pending.maxHr,
        elevationGainM: pending.elevationGainM,
        description: opis.trim().length > 0 ? opis.trim() : null,
        claimTerritory: effectiveClaimChoice,
        deviceName: pending.deviceName,
        sourceName: pending.sourceName,
        points: pending.points,
        placeLabel: krajZasega,
      };

      const odziv = await uploadHealthRun(telo);

      if (!odziv.success) {
        // Offline / server error — stays in the queue with the user's
        // description and choice saved, retried next time the app opens
        // (brief: "If the upload fails (offline), keep the run in the
        // queue ... and retry on the next open").
        await updateQueuedRun(uporabnik.id, pending.workoutUuid, {
          description: opis,
          claimTerritory: effectiveClaimChoice,
          lastUploadError: odziv.error,
        });
        Alert.alert('Could not post', `${odziv.error}\n\nThis run will stay in your queue and retry the next time you open the app.`);
        return;
      }

      await removeFromQueue(uporabnik.id, pending.workoutUuid);
      await markHandled(uporabnik.id, pending.workoutUuid);

      const rezultat = odziv.result;

      // A non-empty caption also posts to the Feed, exactly like a phone
      // run's separate "Post to Feed" step — best-effort, never blocks
      // the result the user is about to see.
      if (opis.trim().length > 0) {
        void createPost({
          type: 'run',
          title: `Run – ${new Date(pending.startedAtUtc).toLocaleDateString()}`,
          content: opis.trim(),
          run_id: rezultat.runId,
        }).catch(() => {});
      }

      if (rezultat.status === 'already_imported') {
        Alert.alert('Already posted', 'This run was already posted earlier.', [{ text: 'OK', onPress: props.onPosted }]);
      } else if (rezultat.status === 'duplicate') {
        Alert.alert(
          'Already recorded',
          "This looks like the same run as one you already saved (maybe from your phone) — it's in your history, but it didn't claim territory again.",
          [{ text: 'OK', onPress: props.onPosted }],
        );
      } else if (rezultat.status === 'declined') {
        Alert.alert('Posted', "Added to your history. Territory wasn't claimed, as you chose.", [{ text: 'OK', onPress: props.onPosted }]);
      } else if (rezultat.status === 'not_claimed' && rezultat.reason === 'speed') {
        // importRun.ts's own sanity check (not the server-side claim
        // function, which never even got called) — a segment implied
        // car speed, so this never attempted to claim at all.
        Alert.alert(
          'Posted',
          "Added to your history. Territory wasn't claimed — part of the route looked faster than running speed.",
          [{ text: 'OK', onPress: props.onPosted }],
        );
      } else if (rezultat.status === 'not_claimed' && rezultat.reason === 'too_old') {
        Alert.alert('Posted', "Added to your history. Territory wasn't claimed — this run is more than 7 days old.", [
          { text: 'OK', onPress: props.onPosted },
        ]);
      } else {
        const sporocilo = territoryResultMessage(rezultat as ClaimTerritoryResult, false);
        if (sporocilo) {
          Alert.alert(sporocilo.title, sporocilo.message, [{ text: 'OK', onPress: props.onPosted }]);
        } else {
          Alert.alert('Posted', 'Added to your history.', [{ text: 'OK', onPress: props.onPosted }]);
        }
      }
    } catch (napaka) {
      console.error('Error posting watch run:', napaka);
      Alert.alert('Error', 'Something went wrong while posting this run.');
    } finally {
      setObjavljanje(false);
    }
  };

  const zavrziTekIzUre = () => {
    if (props.mode !== 'watch' || !pending) return;
    Alert.alert('Discard this run?', "It won't be saved, and won't be offered again.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: async () => {
          setDiscarding(true);
          try {
            const uporabnik = await getCurrentUser();
            if (uporabnik) {
              await removeFromQueue(uporabnik.id, pending.workoutUuid);
              await markHandled(uporabnik.id, pending.workoutUuid);
            }
            props.onDiscarded();
          } finally {
            setDiscarding(false);
          }
        },
      },
    ]);
  };

  // Capture the summary card as an image and share it via the system sheet
  // (Instagram Stories offers it automatically among targets for images).
  const deliKartico = async () => {
    if (!kartcaRef.current?.capture) return;
    setDeljenje(true);
    try {
      const uri = await kartcaRef.current.capture();
      const naVoljo = await Sharing.isAvailableAsync();
      if (!naVoljo) {
        Alert.alert('Not available', 'Sharing is not supported on this device');
        return;
      }
      await Sharing.shareAsync(uri);
    } catch (napaka) {
      console.error('Error sharing card:', napaka);
      Alert.alert('Error', 'Failed to share image');
    } finally {
      setDeljenje(false);
    }
  };

  if (props.mode === 'watch') {
    if (!props.pending) return null;
  } else if (!props.run) {
    return null;
  }

  const summary = props.mode === 'watch' ? pendingToSummary(props.pending!) : runToSummary(props.run!);
  const imaPot = (summary.route?.coordinates?.length ?? 0) > 1;

  // territoryResult's shape, widened just enough to also accept the watch
  // flow's not-yet-posted state (null = "hasn't run through claim at all
  // yet", same as a phone run before its claim call resolves).
  const territoryResult: ClaimTerritoryResult | null = props.mode === 'phone' ? props.territoryResult : null;
  const ozemljeZaseženo = !!territoryResult?.success;
  const ukradenoSkupaj = (territoryResult?.stolen ?? []).reduce((v, s) => v + s.area_m2, 0);

  const headerTitle = props.mode === 'watch' ? 'Review watch run' : 'Post your run';
  const onCloseAny = props.mode === 'watch' ? props.onLater : props.onClose;

  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={onCloseAny}>
      <View style={styles.overlay}>
        {/* Always the dark card color, never '#FFFFFF' — every text color in
            this modal comes from the Aurora theme, which (see Colors.light
            === Colors.dark in constants/theme.ts) renders the same near-white
            regardless of the device's light/dark setting. A light-mode-only
            white background here was the one place that forgot that, which
            made most of this modal's text render white-on-white and vanish
            for anyone not in dark mode. */}
        <ThemedView style={[styles.modal, { backgroundColor: barve.card }]}>
          {/* Header */}
          <View style={[styles.header, { backgroundColor: barve.primary }]}>
            <View style={{ flex: 1 }}>
              <ThemedText style={styles.headerTitle}>{headerTitle}</ThemedText>
              {props.mode === 'watch' && props.queuePosition.total > 1 && (
                <ThemedText style={styles.headerSubtitle}>
                  {props.queuePosition.index + 1} of {props.queuePosition.total}
                </ThemedText>
              )}
            </View>
            <TouchableOpacity onPress={onCloseAny} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <IconSymbol name="xmark" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={[styles.content, { paddingBottom: 20 + insets.bottom }]}
            showsVerticalScrollIndicator={false}>
            {/* Summary card — captured for sharing (Instagram Stories etc.) in phone mode */}
            <View style={styles.shareCardHeaderRow}>
              <ThemedText type="bodyBold">Run summary</ThemedText>
              {props.mode === 'phone' && (
                <View style={styles.shareCardHeaderActions}>
                  {imaPot && (
                    <TouchableOpacity
                      onPress={() => {
                        props.onClose();
                        usmerjevalnik.push(`/replay?runId=${summary.id}`);
                      }}
                      style={styles.shareIconButton}
                      activeOpacity={0.7}>
                      <IconSymbol name="play.fill" size={14} color={AuroraColors.primary} />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    onPress={deliKartico}
                    disabled={deljenje}
                    style={[styles.shareIconButton, deljenje && { opacity: 0.6 }]}
                    activeOpacity={0.7}>
                    <IconSymbol name="square.and.arrow.up" size={16} color={AuroraColors.primary} />
                  </TouchableOpacity>
                </View>
              )}
            </View>

            <ViewShot ref={kartcaRef} options={captureOptions} onLayout={onLayoutKartice} style={styles.shareCardWrap}>
              <View style={styles.shareCard}>
                <ThemedText type="caption" variant="muted" style={styles.shareCardDate}>
                  {summary.title.toUpperCase()}
                </ThemedText>

                {!!summary.recordedOn && (
                  <View style={styles.watchBadgeRow}>
                    {/* No watch glyph exists in ICON_MAPPING (components/ui/icon-symbol.tsx) and an unmapped
                        name silently falls back to a generic circle — the text alone is clearer than that. */}
                    <ThemedText type="caption" variant="muted">
                      ⌚️ Recorded on {summary.recordedOn}
                    </ThemedText>
                  </View>
                )}

                {imaPot && (
                  <View style={styles.shareCardMap}>
                    <HexTerritoryPreview
                      route={summary.route!}
                      trailColor={summary.route?.trailColor}
                      seed={summary.id}
                      height={280}
                      claimed={ozemljeZaseženo}
                    />
                  </View>
                )}

                <View style={styles.heroStat}>
                  <ThemedText type="h1" style={styles.heroValue}>{summary.distanceKm.toFixed(2)}</ThemedText>
                  <ThemedText type="caption" variant="muted" style={styles.heroLabel}>KILOMETERS</ThemedText>
                </View>

                <StatBlock
                  stats={[
                    { value: formatDurationLabel(summary.durationSec), label: 'time' },
                    { value: summary.pace, label: 'pace/km' },
                  ]}
                />

                {/* Watch-mode only — phone mode's card never showed an HR/elevation row
                    before this refactor, and run.avg_heart_rate/elevation_m can be
                    populated on a phone run too, so this must stay gated on mode, not
                    just on the values being present, or phone runs gain a new row. */}
                {props.mode === 'watch' && (!!summary.avgHr || !!summary.elevationM) && (
                  <StatBlock
                    stats={[
                      ...(summary.avgHr ? [{ value: `${summary.avgHr}${summary.maxHr ? ` / ${summary.maxHr}` : ''}`, label: 'avg / max hr' }] : []),
                      ...(summary.elevationM ? [{ value: `${Math.round(summary.elevationM)} m`, label: 'elevation' }] : []),
                    ]}
                  />
                )}

                {props.mode === 'phone' && !!props.coinsEarned && (
                  <View style={styles.coinsRow}>
                    <IconSymbol name="coins.fill" size={16} color={AuroraColors.accentAmber} />
                    <ThemedText type="bodyBold" lightColor={AuroraColors.accentAmber} darkColor={AuroraColors.accentAmber}>
                      +{props.coinsEarned} {besedaZaKovance(props.coinsEarned)}
                    </ThemedText>
                  </View>
                )}

                {props.mode === 'phone' ? (
                  ozemljeZaseženo ? (
                    <View style={styles.zoneStatsWrap}>
                      <StatBlock
                        stats={[
                          {
                            value: formatArea(territoryResult!.claimed_area_m2 ?? 0),
                            label: ukradenoSkupaj > 0 ? 'gained' : 'territory gained',
                          },
                          ...(ukradenoSkupaj > 0 ? [{ value: formatArea(ukradenoSkupaj), label: 'cleared' }] : []),
                          ...(territoryResult!.weakened_count
                            ? [{ value: String(territoryResult!.weakened_count), label: 'weakened' }]
                            : []),
                        ]}
                      />
                      {!!territoryResult!.bounty_earned && (
                        <View style={styles.coinsRow}>
                          <IconSymbol name="bounty.fill" size={16} color={AuroraColors.accentAmber} />
                          <ThemedText type="bodyBold" lightColor={AuroraColors.accentAmber} darkColor={AuroraColors.accentAmber}>
                            +{territoryResult!.bounty_earned} {besedaZaKovance(territoryResult!.bounty_earned)} from bounty
                          </ThemedText>
                        </View>
                      )}
                    </View>
                  ) : (
                    <ThemedText type="caption" variant="muted" style={styles.noZoneHint}>
                      {territoryResult?.reason === 'daily_limit_reached'
                        ? 'You can only claim territory once a day — try again tomorrow'
                        : territoryResult?.reason === 'too_few_points'
                          ? 'Not enough GPS points were recorded to claim this run'
                          : !territoryResult
                            ? 'Close the loop back to the start to claim territory'
                            : 'Territory claim failed'}
                    </ThemedText>
                  )
                ) : (
                  // Watch mode: a PREVIEW of what posting would do, not a
                  // real claim yet — nothing has been uploaded. Only the
                  // gap/loop fact is shown (not an estimated tile count,
                  // which would mean duplicating the server's own PostGIS
                  // claim algorithm client-side — the kind of drift that
                  // already caused a real bug once in this codebase, see
                  // migrations/027_fix_hex_area_latitude_bug.sql).
                  <View style={styles.zoneStatsWrap}>
                    <ThemedText type="caption" variant="muted" style={{ textAlign: 'center' }}>
                      {gapMeters == null
                        ? 'Not enough GPS points to preview a loop'
                        : gapMeters <= 40
                          ? `✓ Loop closed (gap ${Math.round(gapMeters)} m) — posting can claim territory`
                          : `Loop not closed — gap ${Math.round(gapMeters)} m`}
                    </ThemedText>
                  </View>
                )}

                <View style={styles.brandingRow}>
                  <IconSymbol name="hexagon.fill" size={12} color={AuroraColors.primary} />
                  <ThemedText type="caption" variant="muted">ZoneRuns</ThemedText>
                </View>
              </View>
            </ViewShot>

            {/* Count for territory — watch mode only */}
            {props.mode === 'watch' && (
              <View style={styles.claimToggleRow}>
                <View style={{ flex: 1 }}>
                  <ThemedText style={styles.label}>Count for territory</ThemedText>
                  {claimDisabled && (
                    <ThemedText type="caption" variant="muted">{claimDefault?.disabledReason}</ThemedText>
                  )}
                </View>
                <Switch
                  value={effectiveClaimChoice}
                  onValueChange={(v) => void setClaimChoiceInQueue(v)}
                  disabled={claimDisabled}
                  trackColor={{ true: barve.primary }}
                />
              </View>
            )}

            {/* Caption input */}
            <View style={styles.inputContainer}>
              <ThemedText style={styles.label}>What&apos;s on your mind?</ThemedText>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: barve.background,
                    borderColor: barve.primary,
                    color: barve.text,
                  },
                ]}
                value={opis}
                onChangeText={props.mode === 'watch' ? setOpisInQueue : setOpis}
                placeholder="Share your running experience..."
                placeholderTextColor={barve.icon}
                multiline
                numberOfLines={4}
                maxLength={280}
              />
              <ThemedText style={styles.charCount}>{opis.length}/280</ThemedText>
            </View>

            {/* Post */}
            <TouchableOpacity
              style={[styles.postButton, { backgroundColor: barve.primary }, objavljanje && { opacity: 0.6 }]}
              onPress={props.mode === 'watch' ? objaviTekIzUre : obdelajObjavo}
              disabled={objavljanje || discarding}>
              <ThemedText style={styles.postButtonText}>
                {objavljanje ? 'Posting...' : props.mode === 'watch' ? 'Post' : 'Post to Feed'}
              </ThemedText>
            </TouchableOpacity>

            {/* Discard (watch) / Skip (phone) — Skip never had a `disabled`
                prop originally (Skip could always be pressed, even mid-post);
                that's preserved by only disabling this for the new watch path. */}
            <TouchableOpacity
              style={styles.skipButton}
              onPress={props.mode === 'watch' ? zavrziTekIzUre : props.onClose}
              disabled={props.mode === 'watch' && (objavljanje || discarding)}>
              <ThemedText style={[styles.skipButtonText, { color: props.mode === 'watch' ? AuroraColors.danger : barve.icon }]}>
                {discarding ? 'Discarding...' : props.mode === 'watch' ? 'Discard' : 'Skip'}
              </ThemedText>
            </TouchableOpacity>
          </ScrollView>
        </ThemedView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modal: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    // A bare maxHeight here is an *indefinite* size to Yoga (content-based,
    // only clamped afterward) — the scrollArea's flex: 1 below needs a
    // definite parent height to resolve against, so with only maxHeight it
    // collapses to ~0 and only the header (sized by its own content) ever
    // shows. A real height fixes that.
    height: '85%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  headerSubtitle: {
    fontSize: 13,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 2,
  },
  scrollArea: {
    flex: 1,
  },
  content: {
    padding: 20,
  },
  shareCardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing.sm,
  },
  shareCardHeaderActions: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  shareIconButton: {
    width: 34,
    height: 34,
    borderRadius: BorderRadius.full,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.surfaceSolid,
  },
  shareCardWrap: {
    marginBottom: Spacing.md,
  },
  shareCard: {
    backgroundColor: AuroraColors.bgElevated,
    borderRadius: BorderRadius.large,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    padding: Spacing.lg,
  },
  shareCardDate: {
    textAlign: 'center',
    letterSpacing: 1,
    marginBottom: Spacing.sm,
  },
  watchBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginBottom: Spacing.sm,
  },
  shareCardMap: {
    borderRadius: BorderRadius.card,
    overflow: 'hidden',
    marginBottom: Spacing.lg,
  },
  heroStat: {
    alignItems: 'center',
    marginBottom: Spacing.md,
  },
  heroValue: {
    fontSize: 56,
    // type="h1" otherwise brings its own lineHeight (32 * 1.2 = 38.4,
    // see constants/theme.ts) along for the ride — a box shorter than the
    // font size itself, which clipped the top/bottom of every digit here.
    lineHeight: 64,
    letterSpacing: -1,
    textAlign: 'center',
  },
  heroLabel: {
    letterSpacing: 2,
    marginTop: -4,
  },
  coinsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: Spacing.md,
  },
  zoneStatsWrap: {
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AuroraColors.border,
  },
  noZoneHint: {
    textAlign: 'center',
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AuroraColors.border,
  },
  brandingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    marginTop: Spacing.lg,
  },
  claimToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Spacing.sm,
    marginBottom: Spacing.md,
  },
  inputContainer: {
    marginBottom: 20,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
  },
  input: {
    borderWidth: 2,
    borderRadius: BorderRadius.card,
    padding: 16,
    fontSize: 16,
    minHeight: 100,
    textAlignVertical: 'top',
  },
  charCount: {
    fontSize: 12,
    opacity: 0.6,
    textAlign: 'right',
    marginTop: 4,
  },
  postButton: {
    paddingVertical: 16,
    borderRadius: BorderRadius.card,
    alignItems: 'center',
    marginBottom: 12,
  },
  postButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
  skipButton: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  skipButtonText: {
    fontSize: 14,
  },
});
