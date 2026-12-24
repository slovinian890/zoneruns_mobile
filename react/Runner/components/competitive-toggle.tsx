import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import {
  competitiveFailureMessage,
  competitiveHint,
  getCompetitiveAllowance,
  hasCompetitiveRunLeft,
  isCompetitiveRun,
  makeRunCompetitive,
  type CompetitiveAllowance,
} from '@/services/competitiveRunService';
import { getMyActiveGroup } from '@/services/groupsService';
import { localDateYmd } from '@/services/runsService';
import type { ClaimTerritoryResult, Run } from '@/services/supabase';
import { territoryResultMessage } from '@/services/territoryService';
import { showError, showSuccess } from '@/services/toast';

interface CompetitiveToggleProps {
  run: Run;
  /** Called once, right after the run's territory was captured. */
  onCounted: (result: ClaimTerritoryResult) => void;
  onOpenPaywall: () => void;
}

/**
 * Makes one saved run count: switching it on captures the run's territory
 * immediately, so it can't be switched off again. Give it `key={run.id}` when
 * the parent stays mounted between runs.
 */
export function CompetitiveToggle({ run, onCounted, onOpenPaywall }: CompetitiveToggleProps) {
  const [counted, setCounted] = useState(() => isCompetitiveRun(run));
  const [saving, setSaving] = useState(false);
  const [allowance, setAllowance] = useState<CompetitiveAllowance | null>(null);
  const [groupName, setGroupName] = useState<string | null>(null);

  // On focus rather than on mount, so buying Premium from here unlocks the switch on the way back.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      getCompetitiveAllowance(run.run_date).then((latest) => {
        if (!cancelled) setAllowance(latest);
      });
      getMyActiveGroup().then((group) => {
        if (!cancelled) setGroupName(group?.name ?? null);
      });
      return () => {
        cancelled = true;
      };
    }, [run.run_date]),
  );

  // An allowance that couldn't be fetched doesn't lock the switch: the server checks again anyway.
  const noneLeft = !counted && !!allowance && !hasCompetitiveRunLeft(allowance);

  const turnOn = async () => {
    setSaving(true);
    const result = await makeRunCompetitive(run);
    setSaving(false);

    if (result.success || result.reason === 'already_claimed') {
      setCounted(true);
      if (!result.success) return;
      onCounted(result);
      const captured = territoryResultMessage(result, !!run.is_ghost);
      if (captured) showSuccess(captured.title, captured.message);
      return;
    }

    if (result.reason === 'daily_limit_reached') setAllowance(await getCompetitiveAllowance(run.run_date));
    const failure = competitiveFailureMessage(result);
    showError(failure.title, failure.message);
  };

  const hint = counted
    ? 'This run counts.'
    : saving
      ? 'Taking your tiles…'
      : competitiveHint(allowance, run.run_date === localDateYmd(new Date()), groupName);

  return (
    <View style={[styles.card, counted && styles.cardCounted]}>
      <View style={styles.row}>
        <IconSymbol name="trophy.fill" size={22} color={counted ? AuroraColors.zoneMine : AuroraColors.textMuted} />
        <View style={styles.text}>
          <ThemedText type="bodyBold">Competitive</ThemedText>
          <ThemedText type="caption" variant="secondary">
            {hint}
          </ThemedText>
        </View>
        {saving ? (
          <ActivityIndicator color={AuroraColors.zoneMine} />
        ) : (
          <Switch
            value={counted}
            onValueChange={() => void turnOn()}
            disabled={counted || noneLeft}
            trackColor={{ true: AuroraColors.zoneMine }}
            accessibilityLabel="Competitive"
            accessibilityHint={hint}
          />
        )}
      </View>

      {noneLeft && (
        <Pressable onPress={onOpenPaywall} style={styles.premiumLink} accessibilityRole="button">
          <IconSymbol name="crown.fill" size={14} color={AuroraColors.accentAmber} />
          <ThemedText type="bodyBold" lightColor={AuroraColors.accentAmber} darkColor={AuroraColors.accentAmber}>
            Go unlimited with Premium
          </ThemedText>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 4,
    borderRadius: BorderRadius.large,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.bgElevated,
  },
  cardCounted: {
    borderColor: AuroraColors.zoneMine + '66',
  },
  row: {
    // Room for the two-line hint, so the box doesn't shrink under the finger when it becomes one line.
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 4,
  },
  text: {
    flex: 1,
  },
  premiumLink: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: Spacing.xs,
  },
});
