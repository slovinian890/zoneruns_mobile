import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { RouteThumb } from '@/components/run/route-thumb';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { AuroraColors, Spacing } from '@/constants/theme';
import { useRunCards } from '@/hooks/use-run-cards';
import { describeWhen, formatKm, getMonthSoFar, monthName, type RunSummary } from '@/services/runProgress';

interface MyRunsCardProps {
  /** Newest first. */
  runs: RunSummary[];
  /** YYYY-MM-DD */
  today: string;
  onOpen: () => void;
}

/** The way to all of the runner's runs, with the shape of the last one. */
export function MyRunsCard({ runs, today, onOpen }: MyRunsCardProps) {
  const latest = runs.at(0);
  const { cards } = useRunCards(useMemo(() => (latest ? [latest.id] : []), [latest]));
  const card = latest && cards[latest.id];
  const month = useMemo(() => getMonthSoFar(runs, today), [runs, today]);

  const facts = !latest
    ? 'Your first run shows up here'
    : month.runs.length > 0
      ? [`${month.runs.length} in ${monthName(today)}`, month.km > 0 && `${formatKm(month.km)} km`].filter(Boolean).join(', ')
      : `Last one: ${describeWhen(latest.run_date, null, today)}`;

  return (
    <GlassCard padding={0} onPress={onOpen}>
      <View style={styles.row}>
        <RouteThumb route={card?.route} color={card?.run.trail_color} size={42} />
        <View style={styles.texts}>
          <ThemedText type="bodyBold">Your runs</ThemedText>
          <ThemedText type="bodySmall" variant="secondary" numberOfLines={1}>{facts}</ThemedText>
        </View>
        <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2, padding: Spacing.sm + 4 },
  texts: { flex: 1 },
});
