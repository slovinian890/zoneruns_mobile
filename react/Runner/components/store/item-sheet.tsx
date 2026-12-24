import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HeroSprite } from '@/components/hero-sprite';
import { HeroForms } from '@/components/heroes/hero-forms';
import { withLook } from '@/components/profile/customize-look';
import { CustomizePreview } from '@/components/profile/customize-preview';
import { useStore } from '@/components/store-provider';
import { FreeCoins } from '@/components/store/coins-tab';
import { ItemPicture } from '@/components/store/item-picture';
import { CoinBar } from '@/components/store/store-cards';
import { lookWith, nextStep, packFor, type StoreItem } from '@/components/store/store-items';
import { ThemedText } from '@/components/themed-text';
import { BottomSheet, type BottomSheetHandle } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { COIN_PACKS } from '@/constants/store-products';
import { AuroraColors, Spacing } from '@/constants/theme';
import { RARITY_COLORS } from '@/services/heroesService';
import type { ProfileCard } from '@/services/profileCardService';

const HERO_SIZE = 176;

const KIND_NAMES: Record<StoreItem['kind'], string> = { hero: 'Hero', frame: 'Photo frame', banner: 'Profile banner' };

interface ItemSheetProps {
  item: StoreItem;
  /** The runner's own profile, to try frames and banners on. */
  card: ProfileCard | null;
  coins: number;
  isPremium: boolean;
  onClosed: () => void;
  /** Resolves to true once it's theirs. */
  onBuy: (item: StoreItem) => Promise<boolean>;
  /** Resolves to true once it's on their profile. */
  onUse: (item: StoreItem) => Promise<boolean>;
  onGetPremium: (item: StoreItem) => void;
  onOpenCoins: () => void;
  onPost: (item: StoreItem) => void;
}

/** One thing from the Store up close: try it, buy it and put it on, without leaving. */
export function ItemSheet({ item, card, coins, isPremium, onClosed, onBuy, onUse, onGetPremium, onOpenCoins, onPost }: ItemSheetProps) {
  const insets = useSafeAreaInsets();
  const store = useStore();
  const sheet = useRef<BottomSheetHandle>(null);
  const [width, setWidth] = useState(0);
  const [tier, setTier] = useState(item.hero?.tier ?? 1);
  const [isBusy, setIsBusy] = useState(false);
  const [isNew, setIsNew] = useState(false);

  const close = () => sheet.current?.close();

  const buy = async () => {
    setIsBusy(true);
    const isBought = await onBuy(item);
    setIsBusy(false);
    if (!isBought) return;
    setTier(1);
    setIsNew(true);
  };

  const use = async () => {
    setIsBusy(true);
    const isOn = await onUse(item);
    setIsBusy(false);
    if (isOn) close();
  };

  const rarity = item.hero?.rarity;
  const missing = item.coinCost - coins;
  const pack = store.isSupported ? packFor(missing, COIN_PACKS) : undefined;
  const packPrice = pack && store.prices[pack.productId]?.displayPrice;

  const renderNew = () => (
    <>
      <Button label="Use it now" onPress={() => void use()} loading={isBusy} />
      {item.kind === 'hero' && (
        <Button
          label="Post to Feed"
          variant="secondary"
          disabled={isBusy}
          onPress={() => {
            close();
            onPost(item);
          }}
        />
      )}
      <Button label="Not now" variant="ghost" onPress={close} disabled={isBusy} />
    </>
  );

  const renderStep = () => {
    switch (nextStep(item, { isPremium, coins })) {
      case 'premium':
        return (
          <>
            <Button label="Get it with Premium" icon="crown.fill" onPress={() => onGetPremium(item)} />
            {!item.owned && (
              <ThemedText type="bodySmall" variant="secondary" style={styles.centered}>
                It also costs {item.coinCost} coins. You have {coins}.
              </ThemedText>
            )}
          </>
        );
      case 'coins':
        return (
          <>
            <View>
              <ThemedText type="bodyBold" style={styles.centered}>{missing} {missing === 1 ? 'coin' : 'coins'} to go</ThemedText>
              <CoinBar share={coins / item.coinCost} />
              <ThemedText type="bodySmall" variant="secondary" style={styles.centered}>
                It costs {item.coinCost} and you have {coins}.
              </ThemedText>
            </View>
            {pack && packPrice ? (
              <View style={styles.pack}>
                <Button
                  label={`Get ${pack.coins} coins for ${packPrice}`}
                  icon="coins.fill"
                  onPress={() => void store.buy(pack.productId)}
                  loading={store.purchasingId === pack.productId}
                />
                {pack.coins > missing && (
                  <ThemedText type="bodySmall" variant="secondary" style={styles.centered}>
                    You keep the {pack.coins - missing} that are left.
                  </ThemedText>
                )}
              </View>
            ) : (
              <Button label="See how to get coins" onPress={onOpenCoins} />
            )}
            <View>
              <ThemedText type="bodyBold">Or earn them</ThemedText>
              <FreeCoins count={3} />
            </View>
          </>
        );
      case 'buy':
        return (
          <>
            <Button label={`Buy for ${item.coinCost}`} icon="coins.fill" onPress={() => void buy()} loading={isBusy} />
            <ThemedText type="bodySmall" variant="secondary" style={styles.centered}>
              You have {coins}. After this, {coins - item.coinCost}.
              {item.kind === 'frame' && ' Frames only show while you have Premium.'}
            </ThemedText>
          </>
        );
      case 'use':
        return <Button label="Use it now" onPress={() => void use()} loading={isBusy} />;
      case 'none':
        return <ThemedText variant="secondary" style={styles.centered}>It’s on your profile now.</ThemedText>;
    }
  };

  const renderPicture = () => {
    if (item.kind === 'hero') {
      const glow = RARITY_COLORS[rarity ?? 'common'];
      return (
        <View style={styles.stage}>
          <LinearGradient colors={[`${glow}${isNew ? '80' : '3D'}`, `${glow}00`]} style={StyleSheet.absoluteFill} />
          <HeroSprite slug={item.slug} tier={tier} size={HERO_SIZE} animated />
        </View>
      );
    }
    return (
      <View style={styles.preview} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
        {card && width > 0 ? (
          <CustomizePreview card={withLook(card, lookWith(item), [])} width={width} showPhoto={item.kind === 'frame'} />
        ) : (
          <ItemPicture item={item} photo={null} size={140} />
        )}
      </View>
    );
  };

  return (
    <BottomSheet ref={sheet} onClosed={onClosed} contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.md }}>
      {renderPicture()}
      <View style={styles.body}>
        <View accessibilityLiveRegion="polite">
          <ThemedText type="h2" style={styles.centered} accessibilityRole="header">
            {isNew ? `${item.name} is yours` : item.name}
          </ThemedText>
          <ThemedText
            type="bodySmall"
            style={[styles.centered, styles.kind, { color: rarity ? RARITY_COLORS[rarity] : AuroraColors.textMuted }]}>
            {rarity ? `${rarity[0].toUpperCase()}${rarity.slice(1)} hero` : KIND_NAMES[item.kind]}
          </ThemedText>
        </View>
        {item.kind === 'hero' && !isNew && (
          <View style={styles.levels}>
            <HeroForms slug={item.slug} ownedTier={item.owned ? item.hero?.tier ?? 1 : null} shownTier={tier} onPreview={setTier} />
            <ThemedText type="caption" variant="secondary" style={styles.centered}>Tap a level to see it grow.</ThemedText>
          </View>
        )}
        {isNew ? renderNew() : renderStep()}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  stage: { height: 226, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: Spacing.sm },
  // Below the handle, so it isn't drawn over the preview.
  preview: { minHeight: 190, marginTop: Spacing.md + 4, marginHorizontal: Spacing.md, alignItems: 'center' },
  body: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm + 4, gap: Spacing.sm + 4 },
  centered: { textAlign: 'center' },
  kind: { marginTop: 2 },
  levels: { gap: 6 },
  pack: { gap: 6 },
});
