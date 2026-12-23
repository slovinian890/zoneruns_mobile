import { Fragment } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { listRowDividerStyle } from '@/components/ui/list-row';
import { MeltItem } from '@/components/ui/melt-scroll';
import { AuroraColors, Spacing } from '@/constants/theme';
import { describeDay, formatKm, formatPace, nameRun, type RunSummary } from '@/services/runProgress';
import { intervalToSeconds } from '@/services/runsService';

interface RunsTabProps {
  /** Newest first. */
  runs: RunSummary[];
  /** Of all time. Null while it isn't known. */
  total: { runs: number; km: number } | null;
  onOpenRun: (runId: string) => void;
  onOpenAll: () => void;
}

const SHOWN_RUNS = 5;

function RunRow({ run, onPress }: { run: RunSummary; onPress: () => void }) {
  const when = [describeDay(run.run_date), run.run_time?.slice(0, 5)].filter(Boolean).join(' · ');
  const seconds = intervalToSeconds(run.duration);
  const pace = seconds > 0 && run.distance_km > 0 ? `${formatPace(seconds / run.distance_km)} /km` : null;
  const isCompetitive = (run.territory_claims?.length ?? 0) > 0;
  const title = nameRun(run.title, run.run_date);
  const km = `${formatKm(Number(run.distance_km))} km`;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[title, when, km, pace, isCompetitive && 'Competitive'].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.text}>
        <View style={styles.titleRow}>
          <ThemedText type="body" numberOfLines={1} style={styles.title}>{title}</ThemedText>
          {isCompetitive && <IconSymbol name="trophy.fill" size={12} color={AuroraColors.zoneMine} />}
        </View>
        <ThemedText type="bodySmall" variant="secondary" numberOfLines={1}>{when}</ThemedText>
      </View>
      <View style={styles.numbers}>
        <ThemedText type="bodyBold" style={styles.number}>{km}</ThemedText>
        {pace && <ThemedText type="bodySmall" variant="secondary" style={styles.number}>{pace}</ThemedText>}
      </View>
    </Pressable>
  );
}

/** The latest runs, and the way to all of them. Melts as one card, so it belongs straight in a MeltSection. */
export function RunsTab({ runs, total, onOpenRun, onOpenAll }: RunsTabProps) {
  if (runs.length === 0) {
    return (
      <MeltItem>
        <GlassCard>
          <ThemedText type="bodyBold">No runs yet</ThemedText>
          <ThemedText type="bodySmall" variant="secondary">Go to the Run tab and start your first one.</ThemedText>
        </GlassCard>
      </MeltItem>
    );
  }

  return (
    <MeltItem>
      <GlassCard padding={0}>
        {runs.slice(0, SHOWN_RUNS).map((run) => (
          <Fragment key={run.id}>
            <RunRow run={run} onPress={() => onOpenRun(run.id)} />
            <View style={[listRowDividerStyle, styles.divider]} />
          </Fragment>
        ))}
        <Pressable
          onPress={onOpenAll}
          accessibilityRole="button"
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
          <ThemedText type="body" style={styles.all}>See all runs</ThemedText>
          {total && (
            <ThemedText type="bodySmall" variant="secondary" style={styles.number}>
              {`${total.runs} ${total.runs === 1 ? 'run' : 'runs'}, ${formatKm(total.km)} km`}
            </ThemedText>
          )}
          <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
        </Pressable>
      </GlassCard>
    </MeltItem>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 48,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  pressed: {
    opacity: 0.6,
  },
  divider: {
    marginLeft: Spacing.md,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs + 1,
  },
  title: {
    flexShrink: 1,
  },
  numbers: {
    alignItems: 'flex-end',
    gap: 2,
  },
  number: {
    fontVariant: ['tabular-nums'],
  },
  all: {
    flex: 1,
  },
});
