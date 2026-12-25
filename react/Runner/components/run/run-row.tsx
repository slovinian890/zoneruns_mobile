import { memo } from 'react';
import { StyleSheet, View } from 'react-native';

import { RouteThumb } from '@/components/run/route-thumb';
import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, Spacing } from '@/constants/theme';
import { describeWhen, formatKm, formatPace, nameRun, type RunSummary } from '@/services/runProgress';
import { intervalToSeconds } from '@/services/runsService';
import type { RunCard } from '@/services/supabase';

/** "38:21" or "1:02:09" */
export function formatDuration(seconds: number): string {
  const rest = `${String(Math.floor((seconds % 3600) / 60)).padStart(seconds >= 3600 ? 2 : 1, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${rest}` : rest;
}

interface RunRowProps {
  run: RunSummary;
  /** Undefined until it has loaded. */
  card: RunCard | undefined;
  /** YYYY-MM-DD */
  today: string;
  /** Missing for a run that is still only on the phone: there is nothing to open yet. */
  onOpen?: (runId: string) => void;
}

/** One run in one row: its shape, when it was, how far and how fast, and what it took. */
export const RunRow = memo(function RunRow({ run, card, today, onOpen }: RunRowProps) {
  const seconds = intervalToSeconds(run.duration);
  const distance = Number(run.distance_km) || 0;
  const pace = seconds > 0 && distance > 0 ? `${formatPace(seconds / distance)} /km` : null;
  const isCompetitive = (run.territory_claims?.length ?? 0) > 0;
  const title = nameRun(run.title, run.run_date);
  const when = describeWhen(run.run_date, run.run_time, today);
  const effort = [formatDuration(seconds), pace].filter(Boolean).join(' · ');
  const km = `${formatKm(distance)} km`;
  const took = !onOpen
    ? 'Not uploaded yet'
    : !isCompetitive
    ? 'Not competitive'
    : card?.captured
      ? `+${card.captured} ${card.captured === 1 ? 'tile' : 'tiles'}`
      : 'Competitive';

  return (
    <Pressable
      onPress={onOpen && (() => onOpen(run.id))}
      disabled={!onOpen}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole={onOpen ? 'button' : undefined}
      accessibilityLabel={[title, when, km, effort, took].join(', ')}>
      <RouteThumb route={card?.route} color={card?.run.trail_color} />
      <View style={styles.texts}>
        <ThemedText type="bodyBold" numberOfLines={1}>{title}</ThemedText>
        <ThemedText type="bodySmall" variant="secondary" numberOfLines={1}>{when}</ThemedText>
        <ThemedText type="bodySmall" variant="secondary" numberOfLines={1} style={styles.tabular}>{effort}</ThemedText>
      </View>
      <View style={styles.numbers}>
        <ThemedText type="bodyBold" style={[styles.km, styles.tabular]}>{km}</ThemedText>
        <ThemedText
          type="bodySmall"
          variant="secondary"
          style={[styles.tabular, isCompetitive && !!card?.captured && styles.took]}>
          {took}
        </ThemedText>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 4,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 1,
  },
  pressed: { opacity: 0.6 },
  texts: { flex: 1 },
  numbers: { alignItems: 'flex-end' },
  km: { fontSize: 18, lineHeight: 24 },
  tabular: { fontVariant: ['tabular-nums'] },
  took: { color: AuroraColors.zoneMine, fontWeight: '600' },
});
