import { Fragment, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { RunRow } from '@/components/run/run-row';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { listRowDividerStyle } from '@/components/ui/list-row';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, Spacing } from '@/constants/theme';
import { useRunCards } from '@/hooks/use-run-cards';
import { formatKm, type RunSummary } from '@/services/runProgress';

interface RunsTabProps {
  /** Newest first. */
  runs: RunSummary[];
  /** YYYY-MM-DD */
  today: string;
  /** Of all time. Null while it isn't known. */
  total: { runs: number; km: number } | null;
  onOpenRun: (runId: string) => void;
  onOpenAll: () => void;
}

const SHOWN_RUNS = 5;

/** The latest runs, and the way to all of them. */
export function RunsTab({ runs, today, total, onOpenRun, onOpenAll }: RunsTabProps) {
  const latest = useMemo(() => runs.slice(0, SHOWN_RUNS), [runs]);
  const { cards } = useRunCards(useMemo(() => latest.map(({ id }) => id), [latest]));

  if (latest.length === 0) {
    return (
      <GlassCard>
        <ThemedText type="bodyBold">No runs yet</ThemedText>
        <ThemedText type="bodySmall" variant="secondary">Go to the Run tab and start your first one.</ThemedText>
      </GlassCard>
    );
  }

  return (
    <GlassCard padding={0}>
      {latest.map((run) => (
        <Fragment key={run.id}>
          <RunRow run={run} card={cards[run.id]} today={today} onOpen={onOpenRun} />
          <View style={[listRowDividerStyle, styles.divider]} />
        </Fragment>
      ))}
      <Pressable
        onPress={onOpenAll}
        accessibilityRole="button"
        style={({ pressed }) => [styles.all, pressed && styles.pressed]}>
        <ThemedText type="bodyBold" style={styles.allText}>See all runs</ThemedText>
        {total && total.runs > 0 && (
          <ThemedText type="bodySmall" variant="secondary" style={styles.number}>
            {`${total.runs} ${total.runs === 1 ? 'run' : 'runs'}, ${formatKm(total.km)} km`}
          </ThemedText>
        )}
        <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
      </Pressable>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  divider: { marginLeft: Spacing.md },
  all: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 52,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  allText: { flex: 1 },
  number: { fontVariant: ['tabular-nums'] },
  pressed: { opacity: 0.6 },
});
