import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { ListRow } from '@/components/ui/list-row';
import { TouchableOpacity } from '@/components/ui/pressable';
import { AuroraColors, Spacing } from '@/constants/theme';
import type { GettingStartedSteps } from '@/services/gettingStartedService';

interface GettingStartedCardProps {
  steps: GettingStartedSteps;
  onStartRun: () => void;
  onFindRunners: () => void;
  onJoinGroup: () => void;
  onDismiss: () => void;
}

/** The new-user checklist at the top of the feed. */
export function GettingStartedCard({ steps, onStartRun, onFindRunners, onJoinGroup, onDismiss }: GettingStartedCardProps) {
  const rows: { icon: IconSymbolName; title: string; subtitle: string; done: boolean; onPress: () => void }[] = [
    { icon: 'figure.run', title: 'Go for your first run', subtitle: 'Take the tiles you run through', done: steps.hasRun, onPress: onStartRun },
    { icon: 'person.2.fill', title: 'Follow a runner', subtitle: 'See their runs and race them for tiles', done: steps.hasFollowed, onPress: onFindRunners },
    { icon: 'flag.fill', title: 'Join a group', subtitle: 'Hold tiles together', done: steps.hasGroup, onPress: onJoinGroup },
  ];

  return (
    <GlassCard style={styles.card}>
      <View style={styles.titleRow}>
        <ThemedText type="h3" style={styles.title}>Welcome to ZoneRuns</ThemedText>
        <TouchableOpacity onPress={onDismiss} hitSlop={12} accessibilityRole="button" accessibilityLabel="Hide getting started">
          <IconSymbol name="xmark" size={18} color={AuroraColors.textMuted} />
        </TouchableOpacity>
      </View>
      {rows.map((row) => (
        <ListRow
          key={row.title}
          leading={
            <View style={styles.stepIcon}>
              <IconSymbol name={row.done ? 'checkmark' : row.icon} size={18} color={row.done ? AuroraColors.success : AuroraColors.primary} />
            </View>
          }
          title={row.title}
          subtitle={row.done ? 'Done' : row.subtitle}
          trailing={row.done ? undefined : <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />}
          onPress={row.done ? undefined : row.onPress}
        />
      ))}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: Spacing.md },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    marginBottom: Spacing.xs,
  },
  title: { flex: 1 },
  stepIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.primarySoft,
  },
});
