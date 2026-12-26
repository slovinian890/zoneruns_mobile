import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useRouter } from 'expo-router';

import { ThemedText } from '@/components/themed-text';
import { tourTarget } from '@/components/tour/tour-targets';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { useMyGroup } from '@/hooks/use-my-group';
import { useMyRank } from '@/hooks/use-my-rank';
import { formatPlace } from '@/services/leaderboardService';
import type { MyHero } from '@/services/supabase';
import { formatTiles } from '@/services/tiles';

interface ShortcutProps {
  icon: IconSymbolName;
  title: string;
  /** What's new behind it. Empty while it isn't known. */
  value: string;
  label?: string;
  onPress: () => void;
}

function Shortcut({ icon, title, value, label = value, onPress }: ShortcutProps) {
  const [isPressed, setIsPressed] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setIsPressed(true)}
      onPressOut={() => setIsPressed(false)}
      accessibilityRole="button"
      accessibilityLabel={[title, label].filter(Boolean).join(', ')}
      style={styles.place}>
      <Animated.View style={[styles.tile, isPressed && styles.pressed]}>
        <IconSymbol name={icon} size={20} color={AuroraColors.text} />
        <ThemedText type="bodySmall" style={styles.title} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>
          {title}
        </ThemedText>
        {/* A space keeps the height while the number is on its way. */}
        <ThemedText type="caption" variant="secondary" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>
          {value || ' '}
        </ThemedText>
      </Animated.View>
    </Pressable>
  );
}

interface ProfileShortcutsProps {
  userId: string;
  heroes: MyHero[];
  /** Null while the balance isn't known yet. */
  coins: number | null;
}

/** The four places people go to most, each with its number of today. */
export function ProfileShortcuts({ userId, heroes, coins }: ProfileShortcutsProps) {
  const router = useRouter();
  const { groups } = useMyGroup();
  const rank = useMyRank(userId);

  const group = groups?.group;
  const groupValue = !groups ? '' : !group ? 'Join one' : group.weekPlace ? formatPlace(group.weekPlace) : formatTiles(group.tiles);
  const openGroup = () => {
    if (group && groups.count === 1) router.push({ pathname: '/group-detail', params: { groupId: group.id } });
    else router.push('/groups');
  };

  return (
    <View ref={tourTarget('profile-shortcuts')} collapsable={false} style={styles.row}>
      <Shortcut
        icon="star.fill"
        title="Heroes"
        value={heroes.length > 0 ? `${heroes.filter(({ owned }) => owned).length}/${heroes.length}` : ''}
        onPress={() => router.push('/heroes')}
      />
      <Shortcut icon="person.2.fill" title="Group" value={groupValue} onPress={openGroup} />
      <Shortcut icon="trophy.fill" title="Ranks" value={rank ? `#${rank}` : 'See all'} onPress={() => router.push('/leaderboard')} />
      <Shortcut
        icon="bag.fill"
        title="Store"
        value={coins === null ? '' : coins.toLocaleString('en-US')}
        label={coins === null ? '' : `${coins} coins`}
        onPress={() => router.push('/store')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: Spacing.sm - 2 },
  place: { flex: 1 },
  tile: {
    alignItems: 'center',
    gap: 2,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.xs,
    borderRadius: BorderRadius.large,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    borderTopColor: AuroraColors.highlight,
    backgroundColor: AuroraColors.surface,
    transform: [{ scale: 1 }],
    transitionProperty: 'transform',
    transitionDuration: '120ms',
    transitionTimingFunction: 'ease-out',
  },
  pressed: { transform: [{ scale: 0.97 }] },
  title: { fontWeight: '700', marginTop: 2 },
});
