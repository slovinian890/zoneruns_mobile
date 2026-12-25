/**
 * The in-app store. Pictures come first: heroes, photo frames, banners and
 * coins each have a tab, Premium is one card that opens the Premium popup, and
 * tapping anything shows it up close in ItemSheet.
 *
 * Buying with money goes through useStore() (components/store-provider.tsx).
 * Everything shown as owned comes from the database, never from the phone, so
 * it's loaded again whenever the store credits something (entitlementVersion).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAmbientVariant } from '@/components/ambient-background';
import type { HeroMoment } from '@/components/heroes/hero-post-card';
import { HeroPostSheet } from '@/components/heroes/hero-post-sheet';
import { withLook } from '@/components/profile/customize-look';
import { useStore } from '@/components/store-provider';
import { CoinsTab } from '@/components/store/coins-tab';
import { ItemGrid } from '@/components/store/item-grid';
import { ItemSheet } from '@/components/store/item-sheet';
import { NearestHeroCard, PremiumCard } from '@/components/store/store-cards';
import { bannerItems, frameItems, heroItems, lookWith, nearestHero, type StoreItem } from '@/components/store/store-items';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { CoinPill } from '@/components/ui/coin-pill';
import { EmptyState } from '@/components/ui/empty-state';
import { Pressable } from '@/components/ui/pressable';
import { ScreenHeader } from '@/components/ui/screen-header';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { PRIVACY_URL, TERMS_URL } from '@/constants/store-products';
import { AuroraColors, Spacing } from '@/constants/theme';
import * as Haptics from '@/services/haptics';
import { getMyHeroes, unlockHero } from '@/services/heroesService';
import { askForPremium } from '@/services/premiumRequest';
import { cacheMyCard, getCachedMyCard, getMyProfileCard, type ProfileCard } from '@/services/profileCardService';
import {
  buyBanner,
  buyFrame,
  getBannerThemes,
  getPhotoFrames,
  saveProfileLook,
  type BannerTheme,
  type PhotoFrame,
} from '@/services/profileLookService';
import { getCurrentProfile } from '@/services/profileService';
import { localDateYmd } from '@/services/runsService';
import { getCachedCoins, getCurrentUserStats } from '@/services/statsService';
import type { MyHero } from '@/services/supabase';
import { showError, showSuccess } from '@/services/toast';

const TABS = [
  { key: 'heroes', label: 'Heroes' },
  { key: 'frames', label: 'Frames' },
  { key: 'banners', label: 'Banners' },
  { key: 'coins', label: 'Coins' },
];

const TRY_AGAIN = 'Check your internet and try again.';

export default function StoreScreen() {
  useAmbientVariant('default');
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const store = useStore();
  const { tab: firstTab } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState(() => TABS.find(({ key }) => key === firstTab)?.key ?? 'heroes');

  const [coins, setCoins] = useState(0);
  const [heroes, setHeroes] = useState<MyHero[]>([]);
  const [frames, setFrames] = useState<PhotoFrame[] | null>(null);
  const [themes, setThemes] = useState<BannerTheme[] | null>(null);
  const [card, setCard] = useState<ProfileCard | null>(null);
  const [isPremium, setIsPremium] = useState(false);
  const [premiumExpiresAt, setPremiumExpiresAt] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [opened, setOpened] = useState<Pick<StoreItem, 'kind' | 'slug'> | null>(null);
  // A hero just bought here, offered for posting to the feed.
  const [heroMoment, setHeroMoment] = useState<HeroMoment | null>(null);
  const lastRequest = useRef(0);

  const load = useCallback(async () => {
    const request = ++lastRequest.current;
    const [{ stats }, heroList, { profile }, frameList, themeList, myCard] = await Promise.all([
      getCurrentUserStats(),
      getMyHeroes(),
      getCurrentProfile(),
      getPhotoFrames(),
      getBannerThemes(),
      getMyProfileCard(localDateYmd(new Date())).catch(() => null),
    ]);
    if (request !== lastRequest.current) return;
    // Whatever failed to load keeps what was there before.
    if (stats) setCoins(stats.coins ?? 0);
    if (heroList.length > 0) setHeroes(heroList);
    if (profile) {
      setIsPremium(!!profile.is_premium);
      setPremiumExpiresAt(profile.premium_expires_at ?? null);
    }
    if (frameList) setFrames(frameList);
    if (themeList) setThemes(themeList);
    if (myCard) setCard(myCard);
    setIsLoading(false);
    setIsRefreshing(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Last time's coins and photo, until the server answers.
  useEffect(() => {
    void Promise.all([getCachedCoins(), getCachedMyCard()]).then(([cachedCoins, cachedCard]) => {
      setCoins((current) => current || (cachedCoins ?? 0));
      setCard((current) => current ?? cachedCard);
    });
  }, []);

  // Something was just credited: a purchase, a restore or a recovered purchase.
  useEffect(() => {
    if (store.entitlementVersion > 0) void load();
  }, [store.entitlementVersion, load]);

  const items = {
    hero: heroItems(heroes),
    frame: frameItems(frames ?? [], card),
    banner: bannerItems(themes ?? [], card),
  };
  const nearest = nearestHero(items.hero, coins);
  // Looked up every time, so the open sheet knows about coins and Premium that just arrived.
  const openedItem = opened && items[opened.kind].find(({ slug }) => slug === opened.slug);

  const buy = async (item: StoreItem): Promise<boolean> => {
    const result =
      item.kind === 'hero' ? await unlockHero(item.hero!.hero_id) : await (item.kind === 'frame' ? buyFrame : buyBanner)(item.slug);
    if (!result.success && result.reason !== 'already_owned') {
      showError(`${item.name} wasn’t bought`, result.reason === 'not_enough_coins' ? 'You need more coins.' : TRY_AGAIN);
      void load();
      return false;
    }
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    void load();
    return true;
  };

  const putOn = async (item: StoreItem): Promise<boolean> => {
    const changes = lookWith(item);
    const { success } = await saveProfileLook(changes);
    if (!success) {
      showError(`${item.name} isn’t on your profile yet`, TRY_AGAIN);
      return false;
    }
    if (card) {
      const changed = withLook(card, changes, heroes);
      setCard(changed);
      cacheMyCard(changed);
    }
    showSuccess(`${item.name} is on your profile`);
    void load();
    return true;
  };

  const getPremiumFor = (item: StoreItem) =>
    askForPremium(router, item.kind === 'banner' ? 'banner' : 'frames', {
      pick: item.slug,
      coins: item.owned ? undefined : item.coinCost,
      // The sheet they came from is still open. It now offers to use or buy the item.
      onUnlocked: () => void load(),
    });

  const refresh = () => {
    setIsRefreshing(true);
    void load();
  };

  const grid = { isPremium, photo: card?.avatar_url ?? null, onOpen: ({ kind, slug }: StoreItem) => setOpened({ kind, slug }) };

  const renderTab = () => {
    if (tab === 'coins') return <CoinsTab heroes={heroes} />;
    if (tab === 'heroes' && heroes.length > 0) {
      return (
        <>
          {/* Where nothing can be bought with money, Premium isn't advertised either. */}
          {(isPremium || store.isSupported) && (
            <PremiumCard
              isPremium={isPremium}
              expiresAt={premiumExpiresAt}
              photo={card?.avatar_url ?? null}
              frame={card?.frame ?? null}
              onOpen={() => askForPremium(router, undefined, { onUnlocked: () => void load() })}
            />
          )}
          {nearest && <NearestHeroCard item={nearest} coins={coins} onOpen={() => grid.onOpen(nearest)} />}
          <ItemGrid items={items.hero} {...grid} />
        </>
      );
    }
    if (tab === 'frames' && frames) {
      return (
        <>
          <ThemedText variant="secondary">Tap a frame to try it on your photo.</ThemedText>
          <View style={styles.group}>
            <ThemedText type="h3">Free with Premium</ThemedText>
            <ItemGrid items={items.frame.filter(({ coinCost }) => coinCost === 0)} {...grid} />
          </View>
          <View style={styles.group}>
            <ThemedText type="h3">{isPremium ? 'For coins' : 'For coins, if you have Premium'}</ThemedText>
            <ItemGrid items={items.frame.filter(({ coinCost }) => coinCost > 0)} {...grid} />
          </View>
        </>
      );
    }
    if (tab === 'banners' && themes) {
      return (
        <>
          <ThemedText variant="secondary">Tap a banner to try it on your profile.</ThemedText>
          <ItemGrid items={items.banner} {...grid} />
        </>
      );
    }
    if (isLoading) return <ActivityIndicator color={AuroraColors.primary} style={styles.loading} accessibilityLabel="Loading" />;
    return (
      <EmptyState
        icon="bag.fill"
        title="This didn’t load"
        subtitle={TRY_AGAIN}
        ctaLabel="Try again"
        onPressCta={() => {
          setIsLoading(true);
          void load();
        }}
      />
    );
  };

  return (
    <ThemedView style={styles.screen}>
      <View>
        <ScreenHeader title="Store" onBack={() => router.back()}>
          <SegmentedControl segments={TABS} value={tab} onChange={setTab} style={styles.tabs} />
        </ScreenHeader>
        <View style={[styles.coins, { top: insets.top + Spacing.md }]}>
          <CoinPill coins={coins} onPress={() => setTab('coins')} />
        </View>
      </View>

      <ScrollView
        // A new tab starts at its top.
        key={tab}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} tintColor={AuroraColors.primary} />}
        showsVerticalScrollIndicator={false}>
        {renderTab()}
        {/* App Review wants Restore, the terms and the privacy policy where things are sold. */}
        <View style={styles.links}>
          {store.isSupported && (
            <Pressable onPress={() => void store.restore()} disabled={store.isRestoring} hitSlop={10} accessibilityRole="button">
              <ThemedText type="bodySmall" variant="secondary">{store.isRestoring ? 'Restoring…' : 'Restore purchases'}</ThemedText>
            </Pressable>
          )}
          <Pressable onPress={() => void Linking.openURL(TERMS_URL)} hitSlop={10} accessibilityRole="link">
            <ThemedText type="bodySmall" variant="secondary">Terms of Use</ThemedText>
          </Pressable>
          <Pressable onPress={() => void Linking.openURL(PRIVACY_URL)} hitSlop={10} accessibilityRole="link">
            <ThemedText type="bodySmall" variant="secondary">Privacy Policy</ThemedText>
          </Pressable>
        </View>
      </ScrollView>

      {openedItem && (
        <ItemSheet
          key={`${openedItem.kind}-${openedItem.slug}`}
          item={openedItem}
          card={card}
          coins={coins}
          isPremium={isPremium}
          onClosed={() => setOpened(null)}
          onBuy={buy}
          onUse={putOn}
          onGetPremium={getPremiumFor}
          onOpenCoins={() => {
            setOpened(null);
            setTab('coins');
          }}
          onPost={({ hero }) => hero && setHeroMoment({ kind: 'unlocked', hero })}
        />
      )}
      <HeroPostSheet moment={heroMoment} onClose={() => setHeroMoment(null)} />
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'transparent' },
  coins: { position: 'absolute', right: Spacing.md },
  tabs: { marginTop: Spacing.sm + 4 },
  content: { flexGrow: 1, padding: Spacing.md, paddingTop: Spacing.sm, gap: Spacing.md },
  group: { gap: Spacing.sm },
  loading: { marginVertical: Spacing.xl * 2 },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: Spacing.md,
    rowGap: Spacing.sm,
    marginTop: 'auto',
    paddingTop: Spacing.md,
  },
});
