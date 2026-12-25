import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { AuroraColors, Spacing } from '@/constants/theme';
import { describeProblem, TILE_PRICE_FROM, type TileOffer, type TileOfferAnswer } from '@/services/tileShop';

interface BuySheetProps {
  count: number;
  isPremium: boolean;
  /** Null while the price is loading. */
  offer: TileOfferAnswer | null;
  coins: number;
  isBusy: boolean;
  onBuy: (total: number) => void;
  onGetPremium: () => void;
  onGetCoins: () => void;
}

function PriceRow({ icon, color, label, amount }: { icon: IconSymbolName; color: string; label: string; amount: string }) {
  return (
    <View style={styles.row} accessible>
      <IconSymbol name={icon} size={16} color={color} style={styles.icon} />
      <ThemedText type="bodySmall" style={styles.label}>{label}</ThemedText>
      <ThemedText type="bodyBold" style={styles.amount}>{amount}</ThemedText>
    </View>
  );
}

function describeHeat({ tiles }: TileOffer): string {
  if (tiles.length > 1) return 'Hot zone';
  const { fights } = tiles[0];
  return `Hot zone, ${fights} ${fights === 1 ? 'fight' : 'fights'} here this week`;
}

function Price({ offer, coins, isBusy, onBuy, onGetCoins }: Pick<BuySheetProps, 'coins' | 'isBusy' | 'onBuy' | 'onGetCoins'> & { offer: TileOffer }) {
  const { tiles, start, heat, extra, total, left_today } = offer;
  const left = left_today - tiles.length;
  return (
    <>
      <View style={styles.prices}>
        <PriceRow
          icon="hexagon.fill"
          color={AuroraColors.text}
          label={tiles.length === 1 ? 'The tile' : `${tiles.length} tiles`}
          amount={String(start)}
        />
        {heat > 0 && <PriceRow icon="flame.fill" color={AuroraColors.warning} label={describeHeat(offer)} amount={`+${heat}`} />}
        {extra > 0 && <PriceRow icon="plus" color={AuroraColors.textMuted} label="5 more for each tile before it today" amount={`+${extra}`} />}
      </View>
      {coins < total ? (
        <>
          <Button label="Get coins" icon="coins.fill" onPress={onGetCoins} />
          <ThemedText type="caption" variant="secondary" style={styles.note}>
            This costs {total} coins, and you have {coins}.
          </ThemedText>
        </>
      ) : (
        <>
          <Button label={`Buy for ${total} coins`} icon="coins.fill" onPress={() => onBuy(total)} loading={isBusy} />
          <ThemedText type="caption" variant="secondary" style={styles.note}>
            {left === 0 ? 'Then you’ve bought all you can for today.' : `Then you can buy ${left} more today.`}
          </ThemedText>
        </>
      )}
    </>
  );
}

/** About tiles that belong to nobody: how to get them, and what they cost with Premium. */
export function BuySheet({ count, isPremium, offer, coins, isBusy, onBuy, onGetPremium, onGetCoins }: BuySheetProps) {
  return (
    <>
      <View accessibilityLiveRegion="polite">
        <ThemedText type="bodyBold" style={styles.title}>{count === 1 ? 'Free tile' : `${count} free tiles`}</ThemedText>
        <ThemedText type="bodySmall" variant="secondary">
          {isPremium
            ? `Take ${count === 1 ? 'it' : 'them'} with a competitive run, or buy ${count === 1 ? 'it' : 'them'}. Tap more free tiles to add them.`
            : 'Take it with a competitive run. With Premium you can also buy it.'}
        </ThemedText>
      </View>
      {!isPremium ? (
        <Button label={`Buy from ${TILE_PRICE_FROM} coins`} icon="lock.fill" onPress={onGetPremium} />
      ) : !offer ? (
        <Button label="Finding the price" onPress={() => {}} loading />
      ) : offer.success ? (
        <Price offer={offer} coins={coins} isBusy={isBusy} onBuy={onBuy} onGetCoins={onGetCoins} />
      ) : (
        <ThemedText type="bodySmall" lightColor={AuroraColors.warning} darkColor={AuroraColors.warning}>
          {describeProblem(offer, count)}
        </ThemedText>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 17 },
  prices: { gap: Spacing.sm - 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  icon: { width: 20, textAlign: 'center' },
  label: { flex: 1 },
  amount: { fontVariant: ['tabular-nums'] },
  note: { textAlign: 'center' },
});
