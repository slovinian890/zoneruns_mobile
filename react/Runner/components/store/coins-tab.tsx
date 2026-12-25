import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useStore } from '@/components/store-provider';
import { packBuys } from '@/components/store/store-items';
import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { COIN_PACKS, type CoinPack } from '@/constants/store-products';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { coinsForDistance } from '@/services/coinsService';
import type { MyHero } from '@/services/supabase';

/** Every way to get coins without paying. Mirrors claim_daily_login() and award_run_coins() on the server. */
const FREE_WAYS = [
  { what: 'Open the app every day', coins: '1 to 7' },
  { what: 'Run 5 km', coins: String(coinsForDistance(5)) },
  { what: 'Run 10 km', coins: String(coinsForDistance(10)) },
  { what: 'Clear a tile with a bounty', coins: 'its coins' },
];

/** `count` leaves out the last ones where there's little room. */
export function FreeCoins({ count = FREE_WAYS.length }: { count?: number }) {
  return (
    <View>
      {FREE_WAYS.slice(0, count).map(({ what, coins }, i) => (
        <View key={what} style={[styles.way, i > 0 && styles.line]} accessible accessibilityLabel={`${what}, ${coins}`}>
          <ThemedText type="bodySmall" variant="secondary" style={styles.wayText}>{what}</ThemedText>
          <ThemedText type="bodySmall" style={styles.wayCoins}>{coins}</ThemedText>
        </View>
      ))}
    </View>
  );
}

function PackRow({ pack, heroes }: { pack: CoinPack; heroes: MyHero[] }) {
  const store = useStore();
  const price = store.prices[pack.productId]?.displayPrice;
  const worth = packBuys(pack.coins, heroes);
  const isBuying = store.purchasingId === pack.productId;
  return (
    <Pressable
      onPress={() => void store.buy(pack.productId)}
      disabled={!price || !!store.purchasingId}
      accessibilityRole="button"
      accessibilityLabel={`${pack.coins} coins for ${price ?? 'a price that is loading'}. ${worth ?? ''}`}
      accessibilityState={{ disabled: !price || !!store.purchasingId, busy: isBuying }}
      style={({ pressed }) => [styles.pack, pressed && styles.pressed]}>
      <IconSymbol name="coins.fill" size={26} color={AuroraColors.accentAmber} />
      <View style={styles.packText}>
        <View style={styles.packTitle}>
          <ThemedText type="bodyBold">{pack.coins} coins</ThemedText>
          {pack.badge && <ThemedText type="caption" style={styles.badge}>{pack.badge}</ThemedText>}
        </View>
        {worth && <ThemedText type="caption" variant="secondary">{worth}</ThemedText>}
      </View>
      <View style={styles.price}>
        <ThemedText type="bodyBold" style={[styles.priceText, isBuying && styles.hidden]}>{price ?? '…'}</ThemedText>
        {isBuying && <ActivityIndicator size="small" color={AuroraColors.onPrimary} style={StyleSheet.absoluteFill} />}
      </View>
    </Pressable>
  );
}

/** Coin packs, what each one buys, and how to get coins for free. */
export function CoinsTab({ heroes }: { heroes: MyHero[] }) {
  const store = useStore();
  const didPricesFail = !store.isLoadingPrices && COIN_PACKS.every(({ productId }) => !store.prices[productId]);
  return (
    <View style={styles.tab}>
      {store.isSupported &&
        (didPricesFail ? (
          <View style={styles.problem}>
            <ThemedText type="bodyBold" style={styles.centered}>The prices didn’t load</ThemedText>
            <ThemedText type="bodySmall" variant="secondary" style={styles.centered}>Check your internet. Nothing was bought.</ThemedText>
            <Button label="Try again" onPress={store.reloadPrices} style={styles.retry} />
          </View>
        ) : (
          <View style={styles.packs}>
            {COIN_PACKS.map((pack) => <PackRow key={pack.productId} pack={pack} heroes={heroes} />)}
          </View>
        ))}
      <View style={styles.free}>
        <ThemedText type="h3">Get coins for free</ThemedText>
        <FreeCoins />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tab: { gap: Spacing.lg },
  packs: { gap: Spacing.sm },
  pack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 4,
    minHeight: 72,
    padding: Spacing.sm + 4,
    borderRadius: BorderRadius.large,
    backgroundColor: AuroraColors.surface,
  },
  pressed: { opacity: 0.8 },
  packText: { flex: 1, gap: 2 },
  packTitle: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  badge: { color: AuroraColors.accentAmber, fontWeight: '600' },
  price: {
    minWidth: 78,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm + 2,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.primary,
  },
  priceText: { color: AuroraColors.onPrimary, fontVariant: ['tabular-nums'] },
  hidden: { opacity: 0 },
  problem: { gap: 4, padding: Spacing.md, borderRadius: BorderRadius.large, backgroundColor: AuroraColors.surface },
  centered: { textAlign: 'center' },
  retry: { marginTop: Spacing.sm },
  free: { gap: Spacing.xs },
  way: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm, minHeight: 42 },
  line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: AuroraColors.border },
  wayText: { flex: 1 },
  wayCoins: { color: AuroraColors.accentAmber, fontWeight: '600' },
});
