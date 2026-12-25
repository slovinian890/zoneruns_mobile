import { StyleSheet, View } from 'react-native';

import { isMine, tileColor, type Viewer } from '@/components/map/tile-data';
import { RunnerAvatar } from '@/components/runner-look';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import type { Land } from '@/hooks/use-lands';
import type { HexCell } from '@/services/supabase';
import { fortifyNextCost, MAX_HEX_LEVEL } from '@/services/territoryService';
import { formatTimeLeft, urgencyOf } from '@/services/tileClocks';

interface TileSheetProps {
  tile: HexCell;
  viewer: Viewer;
  /** Undefined until its owner has loaded. */
  land: Land | undefined;
  /** Hours until it loses a level. Undefined while that isn't known. */
  hoursLeft: number | undefined;
  /** How many days your run over your own side's tile gives it. */
  fullDays: number;
  coins: number;
  isBusy: boolean;
  onOpenOwner: () => void;
  onFortify: () => void;
  onAddBounty: () => void;
  onSelectMore: () => void;
  onTakeBountyBack: () => void;
}

const LEVELS = Array.from({ length: MAX_HEX_LEVEL }, (_, i) => i + 1);

function describeWayToFree(level: number): string {
  return level === 1
    ? 'One competitive run through or around it, and it’s free.'
    : `${level} competitive runs through or around it, and it’s free.`;
}

const CLOCK_COLORS = { calm: AuroraColors.text, soon: AuroraColors.warning, now: AuroraColors.danger };

function describeTimeUp(level: number, isOurs: boolean, fullDays: number): string {
  const loss = level === 1 ? 'Then it’s nobody’s' : `Then it drops to level ${level - 1}, and one more every day`;
  return isOurs ? `${loss}. Run over it for ${fullDays} new days.` : `${loss}, unless its owner runs over it.`;
}

/** Whose tile it is, how strong it is, and the one thing to do with it. */
export function TileSheet({
  tile,
  viewer,
  land,
  hoursLeft,
  fullDays,
  coins,
  isBusy,
  onOpenOwner,
  onFortify,
  onAddBounty,
  onSelectMore,
  onTakeBountyBack,
}: TileSheetProps) {
  const { level, maxLevel } = tile;
  const color = tileColor(tile);
  const isOurs = isMine(tile, viewer);
  const isPersonal = !tile.ownerGroupId;
  const owner = land?.name ?? (isPersonal ? tile.username : tile.groupName) ?? 'Runner';
  const nextCost = fortifyNextCost(maxLevel);
  const isMyOwn = isPersonal && tile.userId === viewer.userId;

  return (
    <>
      <Pressable
        style={styles.owner}
        onPress={onOpenOwner}
        disabled={isMyOwn}
        accessibilityRole={isMyOwn ? undefined : 'button'}
        accessibilityLabel={`${isMyOwn ? 'Your tile' : `${owner}’s tile`}, level ${level} of ${MAX_HEX_LEVEL}`}>
        {isPersonal ? (
          <RunnerAvatar userId={tile.userId} uri={land?.avatarUrl} size={44} />
        ) : (
          <View style={[styles.groupMark, { backgroundColor: color }]}>
            <ThemedText type="h3" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary}>
              {owner.charAt(0).toUpperCase()}
            </ThemedText>
          </View>
        )}
        <View style={styles.ownerTexts}>
          <ThemedText type="bodyBold" numberOfLines={1} style={styles.title}>
            {isMyOwn ? 'Your tile' : `${owner}’s tile`}
          </ThemedText>
          <ThemedText type="bodySmall" variant="secondary" numberOfLines={1}>
            Level {level} of {MAX_HEX_LEVEL}
            {!isPersonal && tile.username ? ` · taken by ${tile.username}` : ''}
          </ThemedText>
        </View>
        {tile.bountyTotal > 0 && (
          <View style={styles.bounty} accessible accessibilityLabel={`Bounty of ${tile.bountyTotal} coins`}>
            <IconSymbol name="bounty.fill" size={15} color={AuroraColors.accentAmber} />
            <ThemedText type="bodyBold" lightColor={AuroraColors.accentAmber} darkColor={AuroraColors.accentAmber}>
              {tile.bountyTotal}
            </ThemedText>
          </View>
        )}
      </Pressable>

      <View style={styles.strength}>
        <View style={styles.pips} accessible={false} importantForAccessibility="no-hide-descendants">
          {LEVELS.map((pip) => (
            <View
              key={pip}
              style={[
                styles.pip,
                pip <= maxLevel && { backgroundColor: color, opacity: pip <= level ? 1 : 0.35 },
              ]}
            />
          ))}
        </View>
        <ThemedText type="bodySmall" variant="secondary">
          {!isOurs
            ? describeWayToFree(level)
            : level < maxLevel
              ? `Run over it to bring it back to level ${maxLevel}.`
              : 'Each level is one more run a rival needs to free it.'}
        </ThemedText>
      </View>

      {hoursLeft !== undefined && (
        <View style={styles.clock} accessible>
          <IconSymbol name="clock.fill" size={20} color={CLOCK_COLORS[urgencyOf(hoursLeft)]} />
          <View style={styles.ownerTexts}>
            <ThemedText type="bodyBold" lightColor={CLOCK_COLORS[urgencyOf(hoursLeft)]} darkColor={CLOCK_COLORS[urgencyOf(hoursLeft)]}>
              {formatTimeLeft(hoursLeft)} left
            </ThemedText>
            <ThemedText type="bodySmall" variant="secondary">{describeTimeUp(level, isOurs, fullDays)}</ThemedText>
          </View>
        </View>
      )}

      {!isOurs && tile.myBounty > 0 && (
        <View style={styles.myBounty}>
          <ThemedText type="bodySmall" style={styles.myBountyText}>Your bounty: {tile.myBounty} coins</ThemedText>
          <Pressable onPress={onTakeBountyBack} disabled={isBusy} hitSlop={12} accessibilityRole="button">
            <ThemedText type="bodySmall" style={styles.link}>Take it back</ThemedText>
          </Pressable>
        </View>
      )}

      {!isOurs ? (
        <View style={styles.actions}>
          <Button label="Add a bounty" icon="bounty.fill" onPress={onAddBounty} disabled={isBusy} style={styles.main} />
          <Button label="Select more" variant="secondary" onPress={onSelectMore} disabled={isBusy} />
        </View>
      ) : nextCost === null ? (
        <ThemedText type="bodySmall" variant="secondary">This tile is as strong as it gets.</ThemedText>
      ) : (
        <>
          <Button
            label={`Raise to level ${maxLevel + 1} for ${nextCost} coins`}
            icon="lock.shield.fill"
            onPress={onFortify}
            loading={isBusy}
            disabled={coins < nextCost}
          />
          {coins < nextCost && (
            <ThemedText type="caption" variant="secondary" style={styles.note}>
              You have {coins} coins.
            </ThemedText>
          )}
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  owner: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2 },
  ownerTexts: { flex: 1 },
  title: { fontSize: 17 },
  groupMark: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  bounty: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  strength: { gap: Spacing.sm - 2 },
  clock: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2 },
  pips: { flexDirection: 'row', gap: 4 },
  pip: { flex: 1, height: 6, borderRadius: BorderRadius.full, backgroundColor: AuroraColors.chromeRaised },
  myBounty: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  myBountyText: { flex: 1 },
  link: { fontWeight: '600', textDecorationLine: 'underline' },
  actions: { flexDirection: 'row', gap: Spacing.sm },
  main: { flex: 1 },
  note: { textAlign: 'center' },
});
