import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PillButton } from '@/components/profile/pill-button';
import { ThemedText } from '@/components/themed-text';
import { DragDismissSheet } from '@/components/ui/drag-dismiss-sheet';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import * as Haptics from '@/services/haptics';
import { updateWeeklyGoal } from '@/services/statsService';
import { showError } from '@/services/toast';

const MIN_GOAL_KM = 1;
const MAX_GOAL_KM = 200;
const DEFAULT_GOAL_KM = 15;
const QUICK_GOALS_KM = [10, 15, 20, 25, 30, 40, 50];

const clampGoal = (km: number): number => Math.min(MAX_GOAL_KM, Math.max(MIN_GOAL_KM, Math.round(km)));
const getStartingGoal = (goalKm: number): number => (goalKm > 0 ? clampGoal(goalKm) : DEFAULT_GOAL_KM);

interface GoalSheetProps {
  visible: boolean;
  /** 0 when no goal is set. */
  goalKm: number;
  onClose: () => void;
  /** Called with the new goal once it's saved, 0 when it was turned off. */
  onSaved: (goalKm: number) => void;
}

export function GoalSheet({ visible, goalKm, onClose, onSaved }: GoalSheetProps) {
  const insets = useSafeAreaInsets();
  const [draftKm, setDraftKm] = useState(() => getStartingGoal(goalKm));
  const [savingKm, setSavingKm] = useState<number | null>(null);

  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setDraftKm(getStartingGoal(goalKm));
  }

  const isSaving = savingKm !== null;

  const pick = (km: number) => {
    Haptics.selectionAsync();
    setDraftKm(clampGoal(km));
  };

  const save = async (km: number) => {
    setSavingKm(km);
    const result = await updateWeeklyGoal(km);
    setSavingKm(null);
    if (!result.success) {
      showError('Your goal wasn’t saved', 'Check your internet and try again.');
      return;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onSaved(km);
    onClose();
  };

  return (
    <DragDismissSheet
      visible={visible}
      onClose={onClose}
      contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.lg }]}
      header={
        <View style={styles.header}>
          <ThemedText type="h3" style={styles.title} accessibilityRole="header">
            Weekly goal
          </ThemedText>
          <PillButton
            label="Save"
            tone="light"
            onPress={() => save(draftKm)}
            busy={isSaving && savingKm !== 0}
            disabled={savingKm === 0}
          />
        </View>
      }>
      <View style={styles.stepper}>
        <StepButton
          icon="minus"
          label="One kilometre less"
          onPress={() => pick(draftKm - 1)}
          disabled={isSaving || draftKm <= MIN_GOAL_KM}
        />
        <View
          style={styles.amount}
          accessible
          accessibilityLabel={`${draftKm} kilometres a week`}
          accessibilityLiveRegion="polite">
          <ThemedText maxFontSizeMultiplier={1.3} numberOfLines={1} adjustsFontSizeToFit style={styles.number}>
            {draftKm}
          </ThemedText>
          <ThemedText variant="secondary">km a week</ThemedText>
        </View>
        <StepButton
          icon="plus"
          label="One kilometre more"
          onPress={() => pick(draftKm + 1)}
          disabled={isSaving || draftKm >= MAX_GOAL_KM}
        />
      </View>

      <View style={styles.chips}>
        {QUICK_GOALS_KM.map((km) => (
          <GoalChip key={km} km={km} selected={km === draftKm} disabled={isSaving} onPress={() => pick(km)} />
        ))}
      </View>

      {goalKm > 0 && (
        <Pressable
          onPress={() => save(0)}
          disabled={isSaving}
          accessibilityRole="button"
          accessibilityState={{ disabled: isSaving, busy: savingKm === 0 }}
          style={({ pressed }) => [styles.turnOff, (pressed || isSaving) && styles.dimmed]}>
          <ThemedText type="bodySmall" variant="secondary">
            Turn the goal off
          </ThemedText>
        </Pressable>
      )}
    </DragDismissSheet>
  );
}

interface StepButtonProps {
  icon: IconSymbolName;
  label: string;
  onPress: () => void;
  disabled: boolean;
}

function StepButton({ icon, label, onPress, disabled }: StepButtonProps) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}>
      <Animated.View style={[styles.stepButton, disabled && styles.dimmed, styles.press, pressed && styles.pressed]}>
        <IconSymbol name={icon} size={20} color={AuroraColors.text} />
      </Animated.View>
    </Pressable>
  );
}

interface GoalChipProps {
  km: number;
  selected: boolean;
  disabled: boolean;
  onPress: () => void;
}

function GoalChip({ km, selected, disabled, onPress }: GoalChipProps) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${km} kilometres`}
      accessibilityState={{ selected, disabled }}>
      <Animated.View style={[styles.chip, selected && styles.chipSelected, styles.press, pressed && styles.pressed]}>
        <ThemedText type="bodyBold" style={selected && styles.chipTextSelected}>
          {km}
        </ThemedText>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  title: { flex: 1 },
  content: { paddingHorizontal: Spacing.md, paddingTop: Spacing.lg, gap: Spacing.lg },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.md },
  amount: { flex: 1, maxWidth: 180, alignItems: 'center' },
  number: { fontSize: 72, lineHeight: 84, fontWeight: '700', fontVariant: ['tabular-nums'] },
  stepButton: {
    width: 56,
    height: 56,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.surfaceStrong,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: Spacing.sm },
  chip: {
    minWidth: 56,
    minHeight: 44,
    paddingHorizontal: Spacing.sm,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.surface,
  },
  chipSelected: { backgroundColor: AuroraColors.primary },
  chipTextSelected: { color: AuroraColors.onPrimary },
  turnOff: { alignSelf: 'center', minHeight: 44, paddingHorizontal: Spacing.md, justifyContent: 'center' },
  dimmed: { opacity: 0.4 },
  press: {
    transform: [{ scale: 1 }],
    transitionProperty: 'transform',
    transitionDuration: '120ms',
    transitionTimingFunction: 'ease-out',
  },
  pressed: { transform: [{ scale: 0.96 }] },
});
