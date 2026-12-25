import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Switch, View } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { RunTeamPicker } from '@/components/run/run-team-picker';
import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import {
  competitiveFailureMessage,
  competitiveHint,
  getCompetitiveAllowance,
  hasCompetitiveRunLeft,
  isCompetitiveRun,
  makeRunCompetitive,
  setRunTeam,
  undoCompetitiveRun,
  type CompetitiveAllowance,
} from '@/services/competitiveRunService';
import { useToday } from '@/hooks/use-today';
import { getMyActiveGroup, getMyGroups } from '@/services/groupsService';
import * as Haptics from '@/services/haptics';
import type { ClaimTerritoryResult, GroupWithRole, Run } from '@/services/supabase';
import { territoryResultMessage } from '@/services/territoryService';
import { showError, showSuccess } from '@/services/toast';

interface CompetitiveToggleProps {
  run: Run;
  /** Called right after the run's territory was captured, or with null after it was given back. */
  onCounted: (result: ClaimTerritoryResult | null) => void;
  /** Called after the run was moved to another team. */
  onTeamChanged?: () => void;
  onOpenPaywall: () => void;
}

/**
 * Makes one saved run count, and says who it was for. Switching it on captures
 * the run's territory immediately, and switching it off gives it back. The team
 * can be changed either way, and the tiles then move along. Give it
 * `key={run.id}` when the parent stays mounted between runs.
 */
export function CompetitiveToggle({ run, onCounted, onTeamChanged, onOpenPaywall }: CompetitiveToggleProps) {
  const today = useToday();
  const [counted, setCounted] = useState(() => isCompetitiveRun(run));
  const [saving, setSaving] = useState(false);
  const [allowance, setAllowance] = useState<CompetitiveAllowance | null>(null);
  // Who the run was for. Undefined on a database that doesn't know, which then goes by the group you run for now.
  const [teamId, setTeamId] = useState(run.group_id);
  const [savingTeam, setSavingTeam] = useState<{ id: string | null } | null>(null);
  const [groups, setGroups] = useState<GroupWithRole[]>([]);
  const [activeGroupName, setActiveGroupName] = useState<string | null>(null);
  const hasTeam = teamId !== undefined;

  // On focus rather than on mount, so buying Premium from here unlocks the switch on the way back.
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      getCompetitiveAllowance(run.run_date).then((latest) => {
        if (!cancelled) setAllowance(latest);
      });
      if (hasTeam) {
        getMyGroups().then((answer) => {
          if (!cancelled && answer.success) setGroups(answer.groups ?? []);
        });
      } else {
        getMyActiveGroup().then((group) => {
          if (!cancelled) setActiveGroupName(group?.name ?? null);
        });
      }
      return () => {
        cancelled = true;
      };
    }, [run.run_date, hasTeam]),
  );

  // An allowance that couldn't be fetched doesn't lock the switch: the server checks again anyway.
  const noneLeft = !counted && !!allowance && !hasCompetitiveRunLeft(allowance);

  // Not found when they left that group, and then the run is just theirs.
  const team = groups.find(({ id }) => id === teamId);
  const groupName = hasTeam ? team?.name ?? null : activeGroupName;

  const pickTeam = async (id: string | null) => {
    setSavingTeam({ id });
    const { success, message } = await setRunTeam(run.id, id);
    setSavingTeam(null);
    if (!success) {
      showError('That didn’t change', message);
      return;
    }
    Haptics.selectionAsync();
    setTeamId(id);
    onTeamChanged?.();
  };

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

  const turnOff = async () => {
    setSaving(true);
    const { success, message } = await undoCompetitiveRun(run.id);
    setSaving(false);
    if (!success) {
      showError('It’s still competitive', message);
      return;
    }
    setCounted(false);
    onCounted(null);
    // The day's competitive run came back too.
    setAllowance(await getCompetitiveAllowance(run.run_date));
  };

  const hint = saving
    ? counted
      ? 'Giving the tiles back…'
      : 'Taking your tiles…'
    : counted
      ? groupName
        ? `This run counts for you and ${groupName}.`
        : 'This run counts.'
      : competitiveHint(allowance, run.run_date === today, groupName, hasTeam);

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
            onValueChange={() => void (counted ? turnOff() : turnOn())}
            // Not while the team is being saved, or the tiles could go to the old one.
            // The database learned to know teams and to switch a run off at the same time.
            disabled={(counted && !hasTeam) || noneLeft || savingTeam !== null}
            trackColor={{ true: AuroraColors.zoneMine }}
            accessibilityLabel="Competitive"
            accessibilityHint={hint}
          />
        )}
      </View>

      {hasTeam && groups.length > 0 && (
        <RunTeamPicker groups={groups} teamId={team?.id ?? null} saving={savingTeam} disabled={saving} onPick={(id) => void pickTeam(id)} />
      )}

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
