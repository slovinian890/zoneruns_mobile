import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { getPersonalBestRows, PersonalBestsList } from '@/components/profile/personal-bests';
import { WeeksChart } from '@/components/profile/weeks-chart';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { listRowDividerStyle } from '@/components/ui/list-row';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, Spacing } from '@/constants/theme';
import type { PersonalBests } from '@/services/profileCardService';
import { firstDayOfLastMonth, getLastWeeks, monthName, type RunSummary } from '@/services/runProgress';

interface StatsTabProps {
  runs: RunSummary[];
  /** YYYY-MM-DD */
  today: string;
  bests: PersonalBests;
  onOpenRun: (runId: string) => void;
}

/** The Stats tab. A chart or a list with nothing in it isn't shown. */
export function StatsTab({ runs, today, bests, onOpenRun }: StatsTabProps) {
  const router = useRouter();
  const hasRunLately = getLastWeeks(runs, today).some(({ km }) => km > 0);
  const hasBests = getPersonalBestRows(bests).length > 0;

  return (
    <>
      {hasRunLately && (
        <WeeksChart
          runs={runs}
          today={today}
          onOpenRun={onOpenRun}
          onOpenWeek={(week) => router.push({ pathname: '/runs', params: { week } })}
        />
      )}
      {hasBests && <PersonalBestsList bests={bests} onOpenRun={onOpenRun} />}
      {!hasRunLately && !hasBests && (
        <GlassCard>
          <ThemedText type="bodyBold">No numbers yet</ThemedText>
          <ThemedText type="bodySmall" variant="secondary">Your records and your weeks show up here after your first run.</ThemedText>
        </GlassCard>
      )}
      <GlassCard padding={0}>
        <LinkRow title="Where you run most" subtitle="Only you can see this" onPress={() => router.push('/run-heat')} />
        <View style={[listRowDividerStyle, styles.divider]} />
        <LinkRow
          title="Month in review"
          subtitle={monthName(firstDayOfLastMonth(today))}
          onPress={() => router.push('/month-review')}
        />
      </GlassCard>
    </>
  );
}

function LinkRow({ title, subtitle, onPress }: { title: string; subtitle: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${subtitle}`}
      style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}>
      <View style={styles.linkText}>
        <ThemedText type="bodyBold">{title}</ThemedText>
        <ThemedText type="bodySmall" variant="secondary">
          {subtitle}
        </ThemedText>
      </View>
      <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, minHeight: 60 },
  linkPressed: { opacity: 0.6 },
  linkText: { flex: 1, gap: 2 },
  divider: { marginHorizontal: Spacing.md },
});
