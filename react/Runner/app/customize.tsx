import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAmbientVariant } from '@/components/ambient-background';
import { changesIn, lookOf, premiumPickIn, purchasesIn, withLook, type PremiumPick, type Purchase } from '@/components/profile/customize-look';
import { BannerOptions, FrameOptions, HeroOptions, LockOptions, SkinOptions, TrailOptions } from '@/components/profile/customize-options';
import { CustomizePreview } from '@/components/profile/customize-preview';
import { PillButton } from '@/components/profile/pill-button';
import { LockPreview } from '@/components/run/lock-preview';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Pressable } from '@/components/ui/pressable';
import { ScreenHeader } from '@/components/ui/screen-header';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { useAppSettings } from '@/hooks/use-app-settings';
import { updateAppSettings, type LockScreenLook } from '@/services/appSettings';
import * as Haptics from '@/services/haptics';
import { getMyHeroes } from '@/services/heroesService';
import { cacheMyCard, getCachedMyCard, getMyProfileCard, type ProfileCard } from '@/services/profileCardService';
import {
  buyBanner,
  buyFrame,
  getBannerThemes,
  getPhotoFrames,
  saveProfileLook,
  type BannerTheme,
  type LookChanges,
  type PhotoFrame,
} from '@/services/profileLookService';
import { askForPremium } from '@/services/premiumRequest';
import { localDateYmd } from '@/services/runsService';
import { getCurrentUserStats } from '@/services/statsService';
import type { MyHero } from '@/services/supabase';
import { setTrailColor } from '@/services/trailColorService';
import { showError } from '@/services/toast';
import { whileBusy } from '@/services/whileBusy';

const TABS = [
  { key: 'trail', label: 'Trail' },
  { key: 'tiles', label: 'Tiles' },
  { key: 'banner', label: 'Banner' },
  { key: 'frame', label: 'Frame' },
  { key: 'hero', label: 'Hero' },
  // Android shows a run as a plain notification.
  ...(Platform.OS === 'ios' ? [{ key: 'lock', label: 'Lock' }] : []),
];

interface Loaded {
  card: ProfileCard | null;
  themes: BannerTheme[] | null;
  frames: PhotoFrame[] | null;
  heroes: MyHero[];
}

const namesOf = (purchases: Purchase[]) => purchases.map(({ name }) => name).join(' and ');
const costOf = (purchases: Purchase[]) => purchases.reduce((sum, { coinCost }) => sum + coinCost, 0);

async function loadEverything(): Promise<Loaded> {
  const [card, themes, frames, heroes] = await Promise.all([
    getMyProfileCard(localDateYmd(new Date())).catch(() => null),
    getBannerThemes(),
    getPhotoFrames(),
    getMyHeroes(),
  ]);
  return { card, themes, frames, heroes };
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.message}>
      <ThemedText variant="secondary" style={styles.centered}>This couldn’t be loaded. Check your connection.</ThemedText>
      <PillButton label="Try again" onPress={onRetry} />
    </View>
  );
}

function UseLookButton({ disabled, busy, onPress }: { disabled: boolean; busy: boolean; onPress: () => void }) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel="Use this look"
      accessibilityState={{ disabled: disabled || busy, busy }}>
      <Animated.View
        style={[
          styles.saveButton,
          disabled && styles.saveButtonDisabled,
          {
            transform: [{ scale: pressed ? 0.96 : 1 }],
            transitionProperty: 'transform',
            transitionDuration: '120ms',
            transitionTimingFunction: 'ease-out',
          },
        ]}>
        {busy ? (
          <ActivityIndicator color={AuroraColors.onPrimary} />
        ) : (
          <ThemedText type="bodyBold" style={styles.saveButtonText}>Use this look</ThemedText>
        )}
      </Animated.View>
    </Pressable>
  );
}

export default function CustomizeScreen() {
  useAmbientVariant('default');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();

  const [card, setCard] = useState<ProfileCard | null>(null);
  const [themes, setThemes] = useState<BannerTheme[] | null>(null);
  const [frames, setFrames] = useState<PhotoFrame[] | null>(null);
  const [heroes, setHeroes] = useState<MyHero[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [tab, setTab] = useState('trail');
  // Kept apart from the card, so a reload never undoes them.
  const [picks, setPicks] = useState<LookChanges>({});
  // Kept on the phone instead of in the profile: only they see it.
  const { lockScreenLook } = useAppSettings();
  const [lockPick, setLockPick] = useState<LockScreenLook | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const loading = useRef<Promise<Loaded> | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    const request = loadEverything();
    loading.current = request;
    const cached = await getCachedMyCard();
    if (cached) setCard((current) => current ?? cached);
    const loaded = await request;
    if (loading.current !== request) return;
    // Whatever failed to load keeps what was there before.
    if (loaded.card) setCard(loaded.card);
    if (loaded.themes) setThemes(loaded.themes);
    if (loaded.frames) setFrames(loaded.frames);
    if (loaded.heroes.length > 0) setHeroes(loaded.heroes);
    setIsLoading(false);
  }, []);

  // On every focus: they may come back from the paywall with Premium, or from Heroes with a new one.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const pick = (choice: LookChanges) => setPicks((current) => ({ ...current, ...choice }));

  const openPaywall = ({ lead, pick: slug }: PremiumPick) => {
    const frame = lead === 'frames' ? frames?.find((option) => option.slug === slug) : undefined;
    askForPremium(router, lead, {
      pick: slug,
      coins: frame && !frame.owned ? frame.coinCost : undefined,
      onUnlocked: () => void applyLook(true),
    });
  };

  const lockLookOf = ({ is_premium }: ProfileCard): LockScreenLook => (is_premium ? lockScreenLook : 'trail');

  const saveLook = async (changes: LookChanges, current: ProfileCard, currentThemes: BannerTheme[], ownedHeroes: MyHero[]) => {
    const result = Object.keys(changes).length > 0 ? await saveProfileLook(changes) : { success: true };
    if (!result.success) {
      const needed = result.reason === 'premium_only' && premiumPickIn(changes, currentThemes);
      if (needed) openPaywall(needed);
      else showError('Your look wasn’t saved', 'Check your internet and try again.');
      return;
    }
    if (lockPick) await updateAppSettings({ lockScreenLook: lockPick });
    if (changes.trailColor) await setTrailColor(changes.trailColor);
    cacheMyCard(withLook(current, changes, ownedHeroes));
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  const tellMissingCoins = (purchases: Purchase[], coins: number) => {
    const cost = costOf(purchases);
    Alert.alert(`${namesOf(purchases)} ${purchases.length > 1 ? 'cost' : 'costs'} ${cost} coins`, `You have ${coins}, so you need ${cost - coins} more.`, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Get coins', onPress: () => router.push({ pathname: '/store', params: { tab: 'coins' } }) },
    ]);
  };

  /** Bought even if something after it fails, so trying again must not ask for coins twice. */
  const markOwned = ({ kind, slug }: Purchase) => {
    const own = <T extends { slug: string; owned: boolean }>(all: T[] | null) =>
      all && all.map((item) => (item.slug === slug ? { ...item, owned: true } : item));
    if (kind === 'banner') setThemes(own);
    else setFrames(own);
  };

  const buyThenSave = async (purchases: Purchase[], save: () => Promise<void>) => {
    await whileBusy(setIsSaving, async () => {
      for (const purchase of purchases) {
        const result = await (purchase.kind === 'banner' ? buyBanner : buyFrame)(purchase.slug);
        if (result.reason === 'not_enough_coins' && result.coins !== undefined) {
          tellMissingCoins([purchase], result.coins);
          return;
        }
        if (result.reason === 'premium_only') {
          openPaywall({ lead: 'frames', pick: purchase.slug });
          return;
        }
        if (!result.success && result.reason !== 'already_owned') {
          showError(`${purchase.name} wasn’t bought`, 'Check your internet and try again.');
          return;
        }
        markOwned(purchase);
      }
      await save();
    });
  };

  /** `justGotPremium` when it runs right after the Premium popup, before the card here knows about it. */
  const applyLook = async (justGotPremium = false) => {
    if (!card) return;
    await whileBusy(setIsSaving, async () => {
      // A reload that's still running may be bringing the Premium they just bought.
      const latest = isLoading ? await loading.current : null;
      const loaded = latest?.card ?? card;
      const current = justGotPremium ? { ...loaded, is_premium: true } : loaded;
      const currentThemes = latest?.themes ?? themes ?? [];
      const currentFrames = latest?.frames ?? frames ?? [];
      const ownedHeroes = latest?.heroes.length ? latest.heroes : heroes;

      const changes = changesIn(picks, current);
      const isLockChanged = lockPick !== null && lockPick !== lockLookOf(current);
      if (Object.keys(changes).length === 0 && !isLockChanged) return;
      const needed =
        premiumPickIn(changes, currentThemes) ?? (isLockChanged && lockPick === 'map' ? { lead: 'lockscreen' as const, pick: 'map' } : null);
      if (needed && !current.is_premium) {
        openPaywall(needed);
        return;
      }

      const save = () => saveLook(changes, current, currentThemes, ownedHeroes);
      const purchases = purchasesIn(changes, currentThemes, currentFrames);
      if (purchases.length === 0) {
        await save();
        return;
      }

      const coins = (await getCurrentUserStats()).stats?.coins;
      if (coins === undefined) {
        showError('Your coins couldn’t be loaded', 'Check your internet and try again.');
      } else if (coins < costOf(purchases)) {
        tellMissingCoins(purchases, coins);
      } else {
        const frameNote = purchases.some(({ kind }) => kind === 'frame') ? ' Photo frames only show while you have Premium.' : '';
        Alert.alert(`Buy ${namesOf(purchases)} for ${costOf(purchases)} coins?`, `You have ${coins} coins.${frameNote}`, [
          { text: 'Not now', style: 'cancel' },
          { text: 'Buy', onPress: () => buyThenSave(purchases, save) },
        ]);
      }
    });
  };

  const renderOptions = (shown: ProfileCard) => {
    const options = { look: lookOf(shown), onPick: pick };
    if (tab === 'trail') return <TrailOptions {...options} />;
    if (tab === 'tiles') return <SkinOptions {...options} isPremium={shown.is_premium} />;
    if (tab === 'banner' && themes) return <BannerOptions {...options} themes={themes} isPremium={shown.is_premium} />;
    if (tab === 'frame' && frames) {
      return <FrameOptions {...options} frames={frames} photo={shown.avatar_url} isPremium={shown.is_premium} />;
    }
    if (tab === 'lock') {
      return <LockOptions look={lockPick ?? lockLookOf(shown)} onPick={setLockPick} isPremium={shown.is_premium} />;
    }
    // Everyone owns at least one hero, so an empty list means it wasn't loaded.
    if (tab === 'hero' && heroes.length > 0) {
      return <HeroOptions {...options} heroes={heroes} onMore={() => router.push('/heroes')} />;
    }
    return isLoading ? <ActivityIndicator color={AuroraColors.text} /> : <LoadFailed onRetry={load} />;
  };

  const shown = card && withLook(card, picks, heroes);
  const hasChanges =
    card !== null && (Object.keys(changesIn(picks, card)).length > 0 || (lockPick !== null && lockPick !== lockLookOf(card)));

  return (
    <ThemedView style={styles.screen}>
      <ScreenHeader title="Customize" onBack={() => router.back()} />
      {shown ? (
        <>
          <View style={styles.top}>
            {tab === 'lock' ? (
              <LockPreview card={shown} look={lockPick ?? lockLookOf(shown)} />
            ) : (
              <CustomizePreview card={shown} width={windowWidth - Spacing.md * 2} showPhoto={tab === 'frame'} />
            )}
            <SegmentedControl segments={TABS} value={tab} onChange={setTab} />
          </View>
          <ScrollView
            // A new tab starts at its top.
            key={tab}
            style={styles.options}
            contentContainerStyle={styles.optionsContent}
            showsVerticalScrollIndicator={false}
            pointerEvents={isSaving ? 'none' : 'auto'}>
            {renderOptions(shown)}
          </ScrollView>
          <View style={[styles.bottom, { paddingBottom: insets.bottom + Spacing.sm }]}>
            <UseLookButton disabled={!hasChanges} busy={isSaving} onPress={() => void applyLook()} />
          </View>
        </>
      ) : (
        <View style={styles.middle}>
          {isLoading ? <ActivityIndicator color={AuroraColors.text} accessibilityLabel="Loading" /> : <LoadFailed onRetry={load} />}
        </View>
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'transparent' },
  top: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, gap: Spacing.md },
  options: { flex: 1 },
  optionsContent: { padding: Spacing.md },
  bottom: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm },
  middle: { flex: 1, justifyContent: 'center', padding: Spacing.md },
  message: { alignItems: 'center', gap: Spacing.md },
  centered: { textAlign: 'center' },
  saveButton: {
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.primary,
  },
  saveButtonDisabled: { opacity: 0.4 },
  saveButtonText: { color: AuroraColors.onPrimary },
});
