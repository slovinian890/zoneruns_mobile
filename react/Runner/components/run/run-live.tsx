import { useEffect, useRef } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HoldButton } from '@/components/run/hold-button';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { AuroraColors, BorderRadius, Shadows, Spacing } from '@/constants/theme';
import * as Haptics from '@/services/haptics';
import { LOOP_CLOSE_THRESHOLD_M } from '@/services/territoryService';

interface RunLiveProps {
  km: number;
  time: string;
  pace: string;
  tilesCrossed: number;
  /** In a straight line. */
  metersToStart: number;
  /** Close enough to the start, after having been far enough away. */
  isLoopClosed: boolean;
  isPaused: boolean;
  isOffline: boolean;
  isSaving: boolean;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onTopHeight: (height: number) => void;
  onBottomHeight: (height: number) => void;
}

/** "1.3 km" or "340 m" */
export function formatWayBack(meters: number): string {
  return meters >= 950 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters / 10) * 10} m`;
}

export function describeLoop({ metersToStart, isLoopClosed, isOffline }: Pick<RunLiveProps, 'metersToStart' | 'isLoopClosed' | 'isOffline'>): {
  icon: IconSymbolName;
  title: string;
  text: string;
} {
  if (isOffline) {
    return { icon: 'exclamationmark.triangle.fill', title: 'No internet', text: 'Your run is paused until it’s back.' };
  }
  if (isLoopClosed) {
    return { icon: 'checkmark.circle.fill', title: 'Loop closed', text: 'Stop here and turn on Competitive to take what’s inside.' };
  }
  if (metersToStart <= LOOP_CLOSE_THRESHOLD_M) {
    return { icon: 'arrow.clockwise', title: 'Run a loop', text: 'Come back to your start to take the tiles inside.' };
  }
  return {
    icon: 'arrow.clockwise',
    title: `${formatWayBack(metersToStart)} back to your start`,
    text: `Finish within ${LOOP_CLOSE_THRESHOLD_M} m of it to close the loop`,
  };
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View accessible accessibilityLabel={`${value} ${label}`}>
      <ThemedText style={styles.statValue}>{value}</ThemedText>
      <ThemedText type="bodySmall" style={styles.statLabel}>{label}</ThemedText>
    </View>
  );
}

/** What a runner needs during a run, big enough to read with a moving arm. */
export function RunLive({ onTopHeight, onBottomHeight, ...run }: RunLiveProps) {
  const insets = useSafeAreaInsets();
  const { isLoopClosed, isOffline, isPaused, isSaving } = run;
  const loop = describeLoop(run);
  const isBright = isLoopClosed && !isOffline;
  const loopColor = isBright ? AuroraColors.onPrimary : AuroraColors.text;

  const wasLoopClosed = useRef(isLoopClosed);
  useEffect(() => {
    if (isLoopClosed && !wasLoopClosed.current) {
      // Three strong ones, to feel it without looking.
      [0, 180, 360].forEach((delay) =>
        setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy), delay),
      );
    }
    wasLoopClosed.current = isLoopClosed;
  }, [isLoopClosed]);

  const measure = (report: (height: number) => void) => (event: LayoutChangeEvent) => report(event.nativeEvent.layout.height);

  return (
    <>
      <View style={styles.top} pointerEvents="none" onLayout={measure(onTopHeight)}>
        <LinearGradient
          colors={['rgba(12,13,15,.94)', 'rgba(12,13,15,.86)', 'rgba(12,13,15,0)']}
          locations={[0, 0.72, 1]}
          style={[styles.topFade, { paddingTop: insets.top + Spacing.sm }]}>
          <View style={styles.distance} accessible accessibilityLabel={`${run.km.toFixed(2)} kilometres`}>
            <ThemedText style={styles.km} allowFontScaling={false}>{run.km.toFixed(2)}</ThemedText>
            <ThemedText style={styles.kmUnit}>km</ThemedText>
            {isPaused && (
              <View style={styles.paused}>
                <ThemedText type="bodyBold" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary}>Paused</ThemedText>
              </View>
            )}
          </View>
          <View style={styles.stats}>
            <Stat value={run.time} label="time" />
            <Stat value={run.pace} label="per km" />
            <Stat value={String(run.tilesCrossed)} label={run.tilesCrossed === 1 ? 'tile crossed' : 'tiles crossed'} />
          </View>
        </LinearGradient>
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + Spacing.sm }]} onLayout={measure(onBottomHeight)}>
        <View
          style={[styles.loop, Shadows.card, isBright && styles.loopBright]}
          accessible
          accessibilityLiveRegion={isBright || isOffline ? 'polite' : 'none'}>
          <IconSymbol name={loop.icon} size={20} color={isOffline ? AuroraColors.accentAmber : isBright ? AuroraColors.onPrimary : AuroraColors.zoneMine} />
          <View style={styles.loopTexts}>
            <ThemedText type="bodyBold" lightColor={loopColor} darkColor={loopColor}>{loop.title}</ThemedText>
            <ThemedText
              type="bodySmall"
              lightColor={isBright ? loopColor : AuroraColors.textMuted}
              darkColor={isBright ? loopColor : AuroraColors.textMuted}>
              {loop.text}
            </ThemedText>
          </View>
        </View>

        <View style={styles.buttons}>
          <Button
            size="large"
            label={isOffline ? 'No internet' : isPaused ? 'Resume' : 'Pause'}
            icon={isPaused ? 'play.fill' : 'pause.fill'}
            onPress={isPaused ? run.onResume : run.onPause}
            disabled={isSaving || isOffline}
            style={styles.pause}
          />
          <HoldButton
            label={'Hold\nto stop'}
            question="Stop and save this run?"
            onHold={run.onStop}
            disabled={isSaving}
            style={styles.stop}
          />
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  top: { position: 'absolute', left: 0, right: 0, top: 0 },
  topFade: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl },
  distance: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  km: {
    fontSize: 88,
    lineHeight: 96,
    fontWeight: '700',
    letterSpacing: -3,
    fontVariant: ['tabular-nums'],
    color: AuroraColors.text,
  },
  kmUnit: { fontSize: 22, lineHeight: 28, color: '#C9C9CF' },
  paused: {
    marginLeft: 'auto',
    alignSelf: 'center',
    paddingVertical: 5,
    paddingHorizontal: Spacing.sm + 4,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.accentAmber,
  },
  stats: { flexDirection: 'row', gap: Spacing.lg },
  statValue: { fontSize: 26, lineHeight: 32, fontWeight: '700', fontVariant: ['tabular-nums'], color: AuroraColors.text },
  statLabel: { color: '#C9C9CF' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, gap: Spacing.sm, paddingHorizontal: Spacing.sm + 2 },
  loop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 4,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.md - 2,
    borderRadius: BorderRadius.large,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.chrome,
  },
  loopBright: { backgroundColor: AuroraColors.zoneMine, borderColor: AuroraColors.zoneMine },
  loopTexts: { flex: 1 },
  buttons: { flexDirection: 'row', gap: Spacing.sm },
  pause: { flex: 1.8 },
  stop: { flex: 1 },
});
