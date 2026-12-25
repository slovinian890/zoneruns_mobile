import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, Spacing } from '@/constants/theme';
import { getMyGroups, setActiveGroup } from '@/services/groupsService';
import type { GroupWithRole, MyActiveGroup } from '@/services/supabase';
import { showError } from '@/services/toast';

interface GroupPickerProps {
  active: MyActiveGroup | null;
  onPicked: (group: MyActiveGroup | null) => void;
  onOpenGroups: () => void;
}

interface RowProps {
  color: string;
  name: string;
  isActive: boolean;
  isSaving: boolean;
  disabled: boolean;
  onPress: () => void;
}

function Row({ color, name, isActive, isSaving, disabled, onPress }: RowProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="radio"
      accessibilityState={{ checked: isActive, busy: isSaving }}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <ThemedText type="bodyBold" numberOfLines={1} style={styles.name}>{name}</ThemedText>
      {isSaving ? (
        <ActivityIndicator size="small" color={AuroraColors.text} />
      ) : (
        isActive && <IconSymbol name="checkmark" size={16} color={AuroraColors.text} />
      )}
    </Pressable>
  );
}

/** Who gets the tiles of the next run. */
export function GroupPicker({ active, onPicked, onOpenGroups }: GroupPickerProps) {
  const [groups, setGroups] = useState<GroupWithRole[] | null>(null);
  /** The id that's being saved. Null is running for yourself. */
  const [saving, setSaving] = useState<{ id: string | null } | null>(null);

  useEffect(() => {
    getMyGroups().then((answer) => setGroups(answer.groups ?? []));
  }, []);

  const pick = async (group: MyActiveGroup | null) => {
    const id = group?.group_id ?? null;
    if (id === (active?.group_id ?? null)) {
      onPicked(active);
      return;
    }
    setSaving({ id });
    const { success } = await setActiveGroup(id);
    setSaving(null);
    if (success) onPicked(group);
    else showError('That didn’t change', 'Check your internet and try again.');
  };

  const rowState = (id: string | null) => ({
    isActive: (active?.group_id ?? null) === id,
    isSaving: saving?.id === id && saving !== null,
    disabled: saving !== null,
  });

  return (
    <>
      <View>
        <ThemedText type="bodyBold" style={styles.title}>Who are you running for?</ThemedText>
        <ThemedText type="bodySmall" variant="secondary">They get the tiles you take. You can still change it for each run, up to 24 hours after it.</ThemedText>
      </View>
      {groups === null ? (
        <ActivityIndicator color={AuroraColors.text} style={styles.loading} />
      ) : (
        <View>
          <Row color={AuroraColors.primary} name="Yourself" {...rowState(null)} onPress={() => pick(null)} />
          {groups.map((group) => (
            <Row
              key={group.id}
              color={group.color}
              name={group.name}
              {...rowState(group.id)}
              onPress={() => pick({ group_id: group.id, name: group.name, color: group.color })}
            />
          ))}
        </View>
      )}
      <Button label={groups?.length === 0 ? 'Find a group' : 'All groups'} variant="secondary" onPress={onOpenGroups} />
    </>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 17 },
  loading: { height: 100 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2, minHeight: 48 },
  pressed: { opacity: 0.6 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  name: { flex: 1 },
});
