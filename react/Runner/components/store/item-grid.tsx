import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { ItemPicture } from '@/components/store/item-picture';
import type { StoreItem } from '@/components/store/store-items';
import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { RARITY_COLORS } from '@/services/heroesService';

interface ItemGridProps {
  items: StoreItem[];
  isPremium: boolean;
  photo: string | null;
  onOpen: (item: StoreItem) => void;
}

/** The bit in the corner: a price, a crown for what needs Premium, or that it's theirs. */
function statusOf(item: StoreItem, isPremium: boolean) {
  if (item.needsPremium && !isPremium && item.owned) return { icon: 'crown.fill', color: AuroraColors.accentAmber, text: '', label: 'with Premium' };
  if (!item.owned) {
    return { icon: 'coins.fill', color: AuroraColors.accentAmber, text: String(item.coinCost), label: `${item.coinCost} coins` };
  }
  return { icon: 'checkmark', color: AuroraColors.success, text: item.inUse ? 'In use' : 'Yours', label: item.inUse ? 'in use' : 'yours' };
}

function ItemCard({ item, isPremium, photo, onOpen }: Omit<ItemGridProps, 'items'> & { item: StoreItem }) {
  const [pressed, setPressed] = useState(false);
  const status = statusOf(item, isPremium);
  const rarity = item.hero?.rarity;
  return (
    <Pressable
      style={styles.cell}
      onPress={() => onOpen(item)}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      accessibilityRole="button"
      accessibilityLabel={[item.name, rarity, status.label].filter(Boolean).join(', ')}>
      <Animated.View
        style={[
          styles.card,
          {
            transform: [{ scale: pressed ? 0.97 : 1 }],
            transitionProperty: 'transform',
            transitionDuration: '120ms',
            transitionTimingFunction: 'ease-out',
          },
        ]}>
        <View style={styles.picture}>
          <ItemPicture item={item} photo={photo} size={PICTURE_SIZE} />
        </View>
        <ThemedText type="bodyBold" numberOfLines={1}>{item.name}</ThemedText>
        <View style={styles.bottom}>
          <ThemedText type="caption" style={[styles.rarity, { color: rarity ? RARITY_COLORS[rarity] : AuroraColors.textMuted }]}>
            {rarity ?? ''}
          </ThemedText>
          <View style={styles.status}>
            <IconSymbol name={status.icon} size={12} color={status.color} />
            {status.text !== '' && <ThemedText type="bodySmall" style={styles.statusText}>{status.text}</ThemedText>}
          </View>
        </View>
      </Animated.View>
    </Pressable>
  );
}

/** Pictures first: big art, a name and one price. Tap one to look closer. */
export function ItemGrid({ items, ...card }: ItemGridProps) {
  return (
    <View style={styles.grid}>
      {items.map((item) => <ItemCard key={item.slug} item={item} {...card} />)}
    </View>
  );
}

const PICTURE_SIZE = 88;

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -Spacing.xs, rowGap: Spacing.sm },
  cell: { width: '50%', paddingHorizontal: Spacing.xs },
  card: { padding: Spacing.sm + 2, borderRadius: BorderRadius.large, backgroundColor: AuroraColors.surface },
  picture: { height: PICTURE_SIZE, alignItems: 'center', justifyContent: 'center', marginBottom: Spacing.sm },
  bottom: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, alignItems: 'center', justifyContent: 'space-between', minHeight: 26 },
  rarity: { textTransform: 'capitalize' },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.surface,
  },
  statusText: { fontWeight: '600', fontVariant: ['tabular-nums'] },
});
