import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MapPill, RoundButton } from '@/components/map/map-controls';
import { getGoalFraction } from '@/components/profile/goal-ring';
import { ThemedText } from '@/components/themed-text';
import { tourTarget } from '@/components/tour/tour-targets';
import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import { GradientButton } from '@/components/ui/gradient-button';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { MiniRing } from '@/components/ui/mini-ring';
import { AuroraColors, Spacing } from '@/constants/theme';
import type { MyWeek } from '@/services/myProgress';
import { formatKm } from '@/services/runProgress';
import type { MyActiveGroup } from '@/services/supabase';

interface RunIdleProps {
  week: MyWeek | null;
  coins: number;
  group: MyActiveGroup | null;
  isGhost: boolean;
  /** Used up for today, and more of them come with Premium. */
  isGhostLocked: boolean;
  /** False while the phone is still finding out where it is. */
  isLocated: boolean;
  isSaving: boolean;
  onOpenWeek: () => void;
  onOpenStore: () => void;
  onLocate: () => void;
  onChooseGroup: () => void;
  onGhost: () => void;
  onStart: () => void;
  onBottomHeight: (height: number) => void;
}

function WeekPills({ week, onOpen }: { week: MyWeek; onOpen: () => void }) {
  const { km, goalKm, streak } = week;
  const goalText = goalKm > 0 ? `${formatKm(km)} of ${formatKm(goalKm)} km` : km > 0 ? `${formatKm(km)} km this week` : 'Set a goal';
  return (
    <>
      {streak.days > 0 && (
        <MapPill onPress={onOpen} label={`${streak.days} days in a row`}>
          <IconSymbol name="flame.fill" size={14} color={streak.ranToday ? AuroraColors.accentAmber : AuroraColors.text} />
          <ThemedText type="bodySmall" style={styles.pillText}>
            {streak.days} {streak.days === 1 ? 'day' : 'days'}
          </ThemedText>
        </MapPill>
      )}
      <MapPill ref={tourTarget('run-week')} onPress={onOpen} label={goalKm > 0 ? `${goalText} this week` : goalText}>
        <MiniRing fraction={getGoalFraction(km, goalKm)} />
        <ThemedText type="bodySmall" style={styles.pillText}>{goalText}</ThemedText>
      </MapPill>
    </>
  );
}

/** What lies over the map before a run: the week on top, and one big button at the bottom. */
export function RunIdle({
  week,
  coins,
  group,
  isGhost,
  isGhostLocked,
  isLocated,
  isSaving,
  onOpenWeek,
  onOpenStore,
  onLocate,
  onChooseGroup,
  onGhost,
  onStart,
  onBottomHeight,
}: RunIdleProps) {
  const insets = useSafeAreaInsets();
  const ghostState = isGhostLocked ? 'Used today' : isGhost ? 'On' : 'Off';

  return (
    <>
      <LinearGradient
        colors={['rgba(12,13,15,.75)', 'rgba(12,13,15,0)']}
        style={[styles.topFade, { height: insets.top + 30 }]}
        pointerEvents="none"
      />
      <View style={[styles.top, { top: insets.top + Spacing.sm }]} pointerEvents="box-none">
        {week && <WeekPills week={week} onOpen={onOpenWeek} />}
        <MapPill ref={tourTarget('run-coins')} onPress={onOpenStore} label={`${coins} coins. Open the store`} style={styles.coins}>
          <IconSymbol name="coins.fill" size={14} color={AuroraColors.accentAmber} />
          <ThemedText type="bodySmall" style={[styles.pillText, styles.coinsText]}>{coins}</ThemedText>
        </MapPill>
      </View>

      <View style={styles.bottom} pointerEvents="box-none">
        <View style={styles.locate} pointerEvents="box-none">
          <RoundButton ref={tourTarget('run-locate')} icon="location.north.fill" label="Show where I am" onPress={onLocate} />
        </View>
        <LinearGradient
          colors={['rgba(12,13,15,0)', 'rgba(12,13,15,.8)', 'rgba(12,13,15,.95)']}
          locations={[0, 0.35, 1]}
          style={[styles.panel, { paddingBottom: TAB_BAR_HEIGHT + insets.bottom + Spacing.md + 4 }]}
          onLayout={({ nativeEvent }) => onBottomHeight(nativeEvent.layout.height)}>
          <View style={styles.choices}>
            <MapPill
              ref={tourTarget('run-team')}
              onPress={onChooseGroup}
              label={`Running for ${group?.name ?? 'yourself'}. Tap to change`}
              style={styles.choice}>
              <View style={[styles.dot, { backgroundColor: group?.color ?? AuroraColors.primary }]} />
              <ThemedText type="bodySmall" style={[styles.pillText, styles.choiceText]} numberOfLines={1}>
                For {group?.name ?? 'yourself'}
              </ThemedText>
              <IconSymbol name="chevron.down" size={12} color={AuroraColors.textMuted} />
            </MapPill>
            <MapPill
              ref={tourTarget('run-ghost')}
              onPress={onGhost}
              label={`Ghost run, ${ghostState}`}
              checked={isGhost}
              style={[styles.choice, isGhost && styles.choiceOn]}>
              <IconSymbol name="ghost.fill" size={14} color={isGhost ? AuroraColors.onPrimary : AuroraColors.text} />
              <ThemedText
                type="bodySmall"
                style={[styles.pillText, styles.choiceText]}
                lightColor={isGhost ? AuroraColors.onPrimary : undefined}
                darkColor={isGhost ? AuroraColors.onPrimary : undefined}
                numberOfLines={1}>
                Ghost run
              </ThemedText>
              <ThemedText
                type="bodySmall"
                lightColor={isGhost ? AuroraColors.onPrimary : AuroraColors.textMuted}
                darkColor={isGhost ? AuroraColors.onPrimary : AuroraColors.textMuted}>
                {ghostState}
              </ThemedText>
            </MapPill>
          </View>
          <View ref={tourTarget('run-start')} collapsable={false}>
            <GradientButton
              label={isSaving ? 'Saving your run…' : isLocated ? 'Start run' : 'Finding you…'}
              icon="play.fill"
              onPress={onStart}
              disabled={!isLocated || isSaving}
            />
          </View>
        </LinearGradient>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  topFade: { position: 'absolute', left: 0, right: 0, top: 0 },
  top: {
    position: 'absolute',
    left: Spacing.sm + 2,
    right: Spacing.sm + 2,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm - 2,
  },
  pillText: { fontWeight: '600' },
  coins: { marginLeft: 'auto' },
  coinsText: { color: AuroraColors.accentAmber },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  locate: { alignItems: 'flex-end', paddingHorizontal: Spacing.sm + 2 },
  panel: { gap: Spacing.sm, paddingTop: Spacing.lg, paddingHorizontal: Spacing.sm + 2 },
  choices: { flexDirection: 'row', gap: Spacing.sm - 2 },
  choice: { flex: 1, minHeight: 42 },
  choiceOn: { backgroundColor: AuroraColors.primary },
  choiceText: { flex: 1 },
  dot: { width: 10, height: 10, borderRadius: 5 },
});
