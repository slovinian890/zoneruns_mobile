import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { HeroSprite } from '@/components/hero-sprite';
import { LeadPicture } from '@/components/premium/lead-picture';
import { useStore } from '@/components/store-provider';
import type { StoreItem } from '@/components/store/store-items';
import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui/avatar';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { MONTHLY_PLAN, YEARLY_PLAN } from '@/constants/store-products';
import { HERO_TIER_COUNT } from '@/constants/hero-sprites';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { RARITY_COLORS } from '@/services/heroesService';

const formatDate = (date: string) => new Date(date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

const PREMIUM_HEIGHT = 96;

interface PremiumCardProps {
  isPremium: boolean;
  expiresAt: string | null;
  photo: string | null;
  /** The frame they wear, to show it off. */
  frame: string | null;
  onOpen: () => void;
}

/** All of Premium in one card. For members it says how long they have it, and opens the App Store's own page to cancel. */
export function PremiumCard({ isPremium, expiresAt, photo, frame, onOpen }: PremiumCardProps) {
  const store = useStore();
  const [width, setWidth] = useState(0);
  const yearly = store.prices[YEARLY_PLAN.productId]?.displayPrice;
  const monthly = store.prices[MONTHLY_PLAN.productId]?.displayPrice;

  const title = isPremium ? 'You have Premium' : 'Premium';
  const text = isPremium
    ? `${expiresAt ? `Until ${formatDate(expiresAt)}. ` : ''}Tap to manage or cancel.`
    : yearly && monthly
      ? `${yearly} a year or ${monthly} a month`
      : 'Gold tiles, moving frames and no limits';

  return (
    <Pressable
      onPress={isPremium ? () => void store.manageSubscription() : onOpen}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${text}`}
      style={({ pressed }) => [styles.premium, pressed && styles.pressed]}>
      <View style={StyleSheet.absoluteFill}>
        <LeadPicture lead="skins" pick="gold" width={width} height={PREMIUM_HEIGHT * 1.3} />
      </View>
      <LinearGradient
        colors={['rgba(23, 19, 10, 0.96)', 'rgba(23, 19, 10, 0.85)', 'rgba(23, 19, 10, 0.1)']}
        locations={[0, 0.5, 0.85]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.premiumText}>
        <View style={styles.titleRow}>
          <IconSymbol name="crown.fill" size={16} color={AuroraColors.accentAmber} />
          <ThemedText type="h3">{title}</ThemedText>
        </View>
        <ThemedText type="bodySmall">{text}</ThemedText>
      </View>
      <Avatar uri={photo} size={44} frame={frame ?? 'aurora'} animatedFrame />
    </Pressable>
  );
}

interface NearestHeroCardProps {
  item: StoreItem;
  coins: number;
  onOpen: () => void;
}

/** The hero they're closest to, as it looks at its highest level. */
export function NearestHeroCard({ item, coins, onOpen }: NearestHeroCardProps) {
  const rarity = item.hero?.rarity ?? 'common';
  const have = Math.min(coins, item.coinCost);
  const isAffordable = coins >= item.coinCost;
  const heading = isAffordable ? 'You can get' : 'Nearly yours';
  const progress = isAffordable ? `Costs ${item.coinCost} coins` : `${have} of ${item.coinCost} coins`;
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={`${heading}: ${item.name}. ${progress}`}
      style={({ pressed }) => [styles.nearest, pressed && styles.pressed]}>
      <LinearGradient
        colors={[`${RARITY_COLORS[rarity]}14`, `${RARITY_COLORS[rarity]}4D`]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.nearestText}>
        <ThemedText type="bodySmall" variant="secondary">{heading}</ThemedText>
        <ThemedText type="h2">{item.name}</ThemedText>
        <ThemedText type="bodySmall" style={[styles.rarity, { color: RARITY_COLORS[rarity] }]}>{rarity}</ThemedText>
        {!isAffordable && <CoinBar share={have / item.coinCost} />}
        <ThemedText type="bodySmall" style={styles.numbers}>{progress}</ThemedText>
      </View>
      <HeroSprite slug={item.slug} tier={HERO_TIER_COUNT} size={132} animated />
    </Pressable>
  );
}

/** How much of a price they have, from 0 to 1. */
export function CoinBar({ share }: { share: number }) {
  return (
    <View style={styles.bar}>
      <View style={[styles.barFill, { width: `${Math.round(share * 100)}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.85 },
  premium: {
    minHeight: PREMIUM_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.md + 6,
    paddingVertical: Spacing.sm + 4,
    borderRadius: BorderRadius.large + 4,
    overflow: 'hidden',
  },
  premiumText: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nearest: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm + 4,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.sm,
    borderRadius: BorderRadius.large + 4,
    overflow: 'hidden',
    backgroundColor: AuroraColors.surface,
  },
  nearestText: { flex: 1, gap: 2 },
  rarity: { textTransform: 'capitalize' },
  numbers: { fontVariant: ['tabular-nums'] },
  bar: { height: 8, borderRadius: 4, marginVertical: 6, overflow: 'hidden', backgroundColor: AuroraColors.surfaceStrong },
  barFill: { height: '100%', borderRadius: 4, backgroundColor: AuroraColors.accentAmber },
});
