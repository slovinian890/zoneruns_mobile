import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import type { Group } from '@/services/supabase';

interface RunTeamPickerProps {
  groups: Pick<Group, 'id' | 'name' | 'color'>[];
  /** Null is running for yourself. */
  teamId: string | null;
  /** The team being saved right now, if any. */
  saving: { id: string | null } | null;
  disabled: boolean;
  onPick: (teamId: string | null) => void;
}

/** Who one run was for: its runner, or one of their groups. */
export function RunTeamPicker({ groups, teamId, saving, disabled, onPick }: RunTeamPickerProps) {
  const teams = [{ id: null, name: 'Yourself', color: AuroraColors.primary }, ...groups];
  return (
    <View style={styles.section}>
      <View>
        <ThemedText type="bodyBold">Who was this run for?</ThemedText>
        <ThemedText type="caption" variant="secondary">You can change it for 24 hours after the run.</ThemedText>
      </View>
      <View style={styles.teams} accessibilityRole="radiogroup">
        {teams.map(({ id, name, color }) => {
          const isPicked = id === teamId;
          const isSaving = saving?.id === id && saving !== null;
          return (
            <Pressable
              key={id ?? 'yourself'}
              onPress={() => onPick(id)}
              disabled={disabled || saving !== null || isPicked}
              accessibilityRole="radio"
              accessibilityLabel={name}
              accessibilityState={{ checked: isPicked, disabled: disabled || saving !== null, busy: isSaving }}
              style={({ pressed }) => [styles.team, isPicked && styles.picked, pressed && styles.pressed]}>
              {isSaving ? (
                <ActivityIndicator size={10} color={AuroraColors.text} />
              ) : (
                <View style={[styles.dot, { backgroundColor: color }]} />
              )}
              <ThemedText type="bodySmall" numberOfLines={1} style={styles.name}>{name}</ThemedText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.sm,
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm + 4,
    paddingBottom: Spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AuroraColors.border,
  },
  teams: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm - 2 },
  team: {
    maxWidth: '100%',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.full,
    borderWidth: 1.5,
    borderColor: AuroraColors.border,
  },
  picked: { borderColor: AuroraColors.primary, backgroundColor: AuroraColors.primarySoft },
  pressed: { opacity: 0.6 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  name: { flexShrink: 1, fontWeight: '600' },
});
