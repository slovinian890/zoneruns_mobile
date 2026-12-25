import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { listRowDividerStyle } from '@/components/ui/list-row';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, Spacing } from '@/constants/theme';
import type { PersonalBests } from '@/services/profileCardService';
import { formatKm, formatPace } from '@/services/runProgress';

interface PersonalBestRow {
  label: string;
  value: string;
  runId?: string;
}

/** The records there are, leaving out the ones without a value. */
export function getPersonalBestRows(bests: PersonalBests): PersonalBestRow[] {
  const { longest_run, best_pace, longest_streak, most_tiles } = bests;
  const rows: PersonalBestRow[] = [];
  if (longest_run) rows.push({ label: 'Longest run', value: `${formatKm(longest_run.km)} km`, runId: longest_run.run_id });
  if (best_pace) rows.push({ label: 'Best pace', value: `${formatPace(best_pace.seconds_per_km)} /km`, runId: best_pace.run_id });
  if (longest_streak > 0) {
    rows.push({ label: 'Longest streak', value: `${longest_streak} ${longest_streak === 1 ? 'day' : 'days'}` });
  }
  if (most_tiles) rows.push({ label: 'Most tiles in one run', value: String(most_tiles.tiles), runId: most_tiles.run_id });
  return rows;
}

interface PersonalBestsListProps {
  bests: PersonalBests;
  /** Leave it out on someone else's profile: their runs can't be opened from here. */
  onOpenRun?: (runId: string) => void;
}

/** The "Personal bests" card. */
export function PersonalBestsList({ bests, onOpenRun }: PersonalBestsListProps) {
  const rows = getPersonalBestRows(bests);

  return (
    <GlassCard>
      <ThemedText type="bodyBold" accessibilityRole="header">
        Personal bests
      </ThemedText>
      {rows.length === 0 && (
        <ThemedText type="bodySmall" variant="secondary" style={styles.empty}>
          Finish a run to set your first records.
        </ThemedText>
      )}
      {rows.map(({ label, value, runId }, i) => {
        const open = onOpenRun && runId ? () => onOpenRun(runId) : undefined;
        const content = (
          <>
            <ThemedText type="bodySmall" variant="secondary" style={styles.label}>
              {label}
            </ThemedText>
            <ThemedText type="bodyBold" style={styles.value}>
              {value}
            </ThemedText>
            {open && <IconSymbol name="chevron.right" size={12} color={AuroraColors.textMuted} />}
          </>
        );
        return (
          <View key={label}>
            {i > 0 && <View style={listRowDividerStyle} />}
            {open ? (
              <Pressable
                onPress={open}
                accessibilityRole="button"
                accessibilityLabel={`${label}, ${value}`}
                accessibilityHint="Opens the run"
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                {content}
              </Pressable>
            ) : (
              <View style={styles.row} accessible accessibilityLabel={`${label}, ${value}`}>
                {content}
              </View>
            )}
          </View>
        );
      })}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  empty: { marginTop: Spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 44, paddingVertical: Spacing.xs },
  // Rows are full width, where a scale looks like the text jumping. ListRow fades too.
  pressed: { opacity: 0.6 },
  label: { flex: 1 },
  value: { fontVariant: ['tabular-nums'] },
});
