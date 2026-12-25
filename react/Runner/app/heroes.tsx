import { ActivityIndicator, Alert, ScrollView, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { useFocusEffect, useRouter } from 'expo-router';

import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { useAmbientVariant } from '@/components/ambient-background';
import { HeroForms } from '@/components/heroes/hero-forms';
import type { HeroMoment } from '@/components/heroes/hero-post-card';
import { HeroPostSheet } from '@/components/heroes/hero-post-sheet';
import { HeroRoster } from '@/components/heroes/hero-roster';
import { HeroStage, type HeroStageHandle } from '@/components/heroes/hero-stage';
import { CoinPill } from '@/components/ui/coin-pill';
import { EmptyState } from '@/components/ui/empty-state';
import { GradientButton } from '@/components/ui/gradient-button';
import { ScreenHeader } from '@/components/ui/screen-header';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, Spacing, BorderRadius } from '@/constants/theme';
import { HERO_TIER_COUNT } from '@/constants/hero-sprites';
import { putHeroOnProfile } from '@/services/activeHero';
import * as Haptics from '@/services/haptics';
import {
  getMyHeroes,
  unlockHero,
  upgradeHero,
  heroUpgradeCost,
  RARITY_COLORS,
} from '@/services/heroesService';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import { getCachedMyCard } from '@/services/profileCardService';
import { getCachedCoins, getCurrentUserStats } from '@/services/statsService';
import { MyHero } from '@/services/supabase';
import { showError, showSuccess } from '@/services/toast';

const RARITY_LABELS: Record<string, string> = {
  common: 'Common',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
};

const HINT_SEEN_KEY = 'hero_stage_hint_seen';
const HEROES_CACHE_KEY = 'heroes';
const MIN_STAGE_HEIGHT = 220;
/** Below this window height the roster gets one row, so the hero keeps its room. */
const TWO_ROW_HEIGHT = 800;

/** Runs for at least this long, so a fast server doesn't skip the wind-up. */
const POWER_UP_MS = 750;
/** Lets the new form leap and land on stage before the popup covers it. */
const POST_POPUP_DELAY_MS = 1300;
const pocakaj = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Who stands on stage first: the active hero, else any the runner owns. */
const zacetniJunak = (junaki: MyHero[]): string | null =>
  (junaki.find((j) => j.is_active) ?? junaki.find((j) => j.owned) ?? junaki[0])?.hero_id ?? null;

export default function HeroesScreen() {
  useAmbientVariant('default');
  const insets = useSafeAreaInsets();
  const { height: visinaOkna } = useWindowDimensions();
  const usmerjevalnik = useRouter();
  const vFokusu = useIsFocused();

  const [junaki, setJunaki] = useState<MyHero[]>([]);
  const [kovanci, setKovanci] = useState(0);
  const [nalaganje, setNalaganje] = useState(true);
  const [zaseden, setZaseden] = useState(false);
  const [izbranId, setIzbranId] = useState<string | null>(null);
  // Another level's form, shown on stage instead of the current one.
  const [predogled, setPredogled] = useState<number | null>(null);
  const [oder, setOder] = useState({ width: 0, height: 0 });
  const [namigViden, setNamigViden] = useState(true);
  // A hero just unlocked or maxed out, offered for posting to the feed.
  const [trenutek, setTrenutek] = useState<HeroMoment | null>(null);
  const casovnikTrenutka = useRef<ReturnType<typeof setTimeout>>(undefined);
  const oderRef = useRef<HeroStageHandle>(null);
  // Until they pick one themselves, the hero on their profile stands on stage.
  const jeIzbral = useRef(false);
  const menjave = useRef(0);

  const naloziPodatke = useCallback(async () => {
    const menjavePrej = menjave.current;
    const nalozi = async () => {
      const [seznam, statsRez] = await Promise.all([getMyHeroes(), getCurrentUserStats()]);
      // A list asked for before the last tap still has the old active hero in it.
      setJunaki((prej) => {
        if (menjave.current === menjavePrej) return seznam;
        const aktivni = prej.find((j) => j.is_active)?.hero_id;
        return seznam.map((j) => ({ ...j, is_active: j.hero_id === aktivni }));
      });
      setIzbranId((prej) => ((jeIzbral.current || seznam.length === 0) && prej) || zacetniJunak(seznam));
      if (statsRez.success) setKovanci(statsRez.stats?.coins ?? 0);
    };
    await nalozi().catch((napaka) => console.error('Error loading heroes:', napaka));
    setNalaganje(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      naloziPodatke();
    }, [naloziPodatke])
  );

  // Last time's heroes, so the hero that just leapt off the profile lands here right away.
  useEffect(() => {
    Promise.all([getCachedJSON<MyHero[]>(HEROES_CACHE_KEY), getCachedCoins(), getCachedMyCard()]).then(([zadnji, shranjeniKovanci, kartica]) => {
      if (!zadnji?.length) return;
      // The Store and Customize change the hero too, and only the card knows about that.
      const aktivni = kartica?.hero?.id;
      const shranjeni = aktivni ? zadnji.map((j) => ({ ...j, is_active: j.hero_id === aktivni })) : zadnji;
      setJunaki((prej) => (prej.length > 0 ? prej : shranjeni));
      setIzbranId((prej) => prej ?? zacetniJunak(shranjeni));
      setKovanci((prej) => prej || (shranjeniKovanci ?? 0));
    });
  }, []);

  useEffect(() => {
    if (!nalaganje && junaki.length > 0) setCachedJSON(HEROES_CACHE_KEY, junaki);
  }, [junaki, nalaganje]);

  useEffect(() => {
    getCachedJSON<boolean>(HINT_SEEN_KEY).then((viden) => setNamigViden(viden === true));
  }, []);

  useEffect(() => () => clearTimeout(casovnikTrenutka.current), []);

  const ponudiObjavo = (nov: HeroMoment) => {
    clearTimeout(casovnikTrenutka.current);
    casovnikTrenutka.current = setTimeout(() => setTrenutek(nov), POST_POPUP_DELAY_MS);
  };

  const skrijNamig = () => {
    if (namigViden) return;
    setNamigViden(true);
    setCachedJSON(HINT_SEEN_KEY, true);
  };

  const izberiJunaka = (junak: MyHero) => {
    if (zaseden) return;
    jeIzbral.current = true;
    setPredogled(null);
    setIzbranId(junak.hero_id);
  };

  const sporociloZaRazlog = (razlog: string | undefined, strosek?: number, trenutniKovanci?: number) => {
    switch (razlog) {
      case 'not_enough_coins':
        return `You need ${strosek} coins and have ${trenutniKovanci}.`;
      case 'max_tier':
        return 'This hero is already at max level.';
      case 'already_owned':
        return 'You already own this hero.';
      default:
        return 'Check your connection and try again.';
    }
  };

  const odkleni = async (junak: MyHero) => {
    setZaseden(true);
    oderRef.current?.charge();
    const [rez] = await Promise.all([unlockHero(junak.hero_id), pocakaj(POWER_UP_MS)]);
    if (rez.success) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setPredogled(null);
      setJunaki((prej) => prej.map((j) => (j.hero_id === junak.hero_id ? { ...j, owned: true, tier: 1 } : j)));
      setKovanci((prej) => prej - junak.unlock_cost);
      ponudiObjavo({ kind: 'unlocked', hero: junak });
    } else {
      oderRef.current?.calm();
      showError(`${junak.name} wasn’t unlocked`, sporociloZaRazlog(rez.reason, rez.cost, rez.coins));
    }
    setZaseden(false);
  };

  const obdelajOdklepanje = (junak: MyHero) => {
    Alert.alert(`Unlock ${junak.name}?`, `This costs ${junak.unlock_cost} coins. You have ${kovanci}.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unlock', onPress: () => void odkleni(junak) },
    ]);
  };

  const obdelajNadgradnjo = async (junak: MyHero) => {
    const strosek = heroUpgradeCost(junak.tier ?? 1);
    setZaseden(true);
    // A preview would hide the change, so go back to the hero as it is now first.
    setPredogled(null);
    oderRef.current?.charge();
    const [rez] = await Promise.all([upgradeHero(junak.hero_id), pocakaj(POWER_UP_MS)]);
    if (rez.success && rez.new_tier) {
      const novNivo = rez.new_tier;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setJunaki((prej) => prej.map((j) => (j.hero_id === junak.hero_id ? { ...j, tier: novNivo } : j)));
      setKovanci((prej) => prej - strosek);
      if (novNivo >= HERO_TIER_COUNT) ponudiObjavo({ kind: 'maxed', hero: junak });
    } else {
      oderRef.current?.calm();
      showError(`${junak.name} didn’t level up`, sporociloZaRazlog(rez.reason, rez.cost, rez.coins));
    }
    setZaseden(false);
  };

  const obdelajAktivacijo = async (junak: MyHero) => {
    const prejsnji = junaki.find((j) => j.is_active)?.hero_id;
    jeIzbral.current = true;
    menjave.current++;
    // Shown right away, undone if the server says no.
    setJunaki((prej) => prej.map((j) => ({ ...j, is_active: j.hero_id === junak.hero_id })));
    Haptics.selectionAsync();
    const rez = await putHeroOnProfile(junak);
    if (rez.success) {
      showSuccess(`${junak.name} is on your profile`);
    } else {
      setJunaki((prej) => prej.map((j) => ({ ...j, is_active: j.hero_id === prejsnji })));
      showError(`Couldn’t switch to ${junak.name}`, sporociloZaRazlog(rez.reason));
    }
  };

  const izmeriOder = (dogodek: LayoutChangeEvent) => {
    const { width, height } = dogodek.nativeEvent.layout;
    setOder((prej) => (prej.width === width && prej.height === height ? prej : { width, height }));
  };

  const steviloOdklenjenih = junaki.filter((j) => j.owned).length;
  const izbran = junaki.find((j) => j.hero_id === izbranId) ?? null;

  const vsebina = () => {
    if (!izbran && nalaganje) {
      return (
        <View style={styles.center}>
          <ActivityIndicator color={AuroraColors.primary} />
        </View>
      );
    }
    if (!izbran) {
      return (
        <EmptyState
          icon="star.fill"
          title="Your heroes didn’t load"
          subtitle="Check your connection and try again."
          ctaLabel="Try again"
          onPressCta={() => {
            setNalaganje(true);
            naloziPodatke();
          }}
        />
      );
    }

    const barvaRedkosti = RARITY_COLORS[izbran.rarity] ?? AuroraColors.textMuted;
    const nivo = izbran.owned ? izbran.tier ?? 1 : null;
    // A locked hero stands there as a silhouette of its final form until a form is picked.
    const jeSilhueta = nivo === null && predogled === null;
    const nivoNaOdru = predogled ?? nivo ?? HERO_TIER_COUNT;
    const naMaksimumu = nivo !== null && nivo >= HERO_TIER_COUNT;
    const strosek = nivo === null ? izbran.unlock_cost : heroUpgradeCost(nivo);
    const manjka = Math.max(0, strosek - kovanci);

    return (
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.sm }]}
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical={false}>
        <View
          style={styles.stage}
          onLayout={izmeriOder}
          onTouchStart={skrijNamig}
          accessible
          accessibilityLabel={`${izbran.name}, ${nivo === null ? 'locked' : `level ${nivo}`}`}>
          {oder.width > 0 && (
            <HeroStage
              ref={oderRef}
              slug={izbran.slug}
              tier={nivoNaOdru}
              width={oder.width}
              height={oder.height}
              rarityColor={barvaRedkosti}
              locked={jeSilhueta}
              interactive
              showFloor
              active={vFokusu}
            />
          )}
          {!namigViden && (
            <Animated.View entering={FadeIn.delay(900).duration(250)} exiting={FadeOut.duration(150)} style={styles.hint} pointerEvents="none">
              <ThemedText type="caption" variant="secondary">Tap, throw or hold {izbran.name}</ThemedText>
            </Animated.View>
          )}
        </View>

        <View style={styles.details}>
          <View style={styles.nameRow}>
            <View style={styles.nameBlock}>
              <ThemedText type="h2" numberOfLines={1}>{izbran.name}</ThemedText>
              <ThemedText type="bodySmall" style={{ color: barvaRedkosti }}>{RARITY_LABELS[izbran.rarity]}</ThemedText>
            </View>
            {nivo !== null && (
              izbran.is_active ? (
                <View style={[styles.chip, styles.chipActive]}>
                  <IconSymbol name="star.fill" size={12} color={AuroraColors.onPrimary} />
                  <ThemedText type="bodySmall" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary}>Active</ThemedText>
                </View>
              ) : (
                <Pressable
                  style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
                  hitSlop={8}
                  onPress={() => obdelajAktivacijo(izbran)}
                  accessibilityRole="button">
                  <ThemedText type="bodySmall">Make active</ThemedText>
                </Pressable>
              )
            )}
          </View>

          <View style={styles.levelRow}>
            <ThemedText type="bodySmall" variant="secondary" style={styles.levelText}>
              {nivo === null ? 'Locked' : naMaksimumu ? 'Max level' : `Level ${nivo}`}
            </ThemedText>
            <View style={styles.levelBar}>
              {Array.from({ length: HERO_TIER_COUNT }, (_, i) => (
                <View
                  key={i}
                  style={[styles.levelStep, nivo !== null && i < nivo && { backgroundColor: barvaRedkosti }]}
                />
              ))}
            </View>
          </View>

          <HeroForms
            slug={izbran.slug}
            ownedTier={nivo}
            shownTier={jeSilhueta ? null : nivoNaOdru}
            onPreview={(tier) => {
              if (!zaseden) setPredogled(tier === nivo ? null : tier);
            }}
          />

          {!naMaksimumu && (
            <GradientButton
              label={
                manjka > 0
                  ? `${manjka} more coins to ${nivo === null ? 'unlock' : 'level up'}`
                  : `${nivo === null ? 'Unlock' : 'Level up'} for ${strosek}`
              }
              icon="coins.fill"
              // Nothing is bought off last time's levels and prices.
              disabled={manjka > 0 || nalaganje}
              busy={zaseden}
              onPress={() => (nivo === null ? obdelajOdklepanje(izbran) : void obdelajNadgradnjo(izbran))}
            />
          )}
        </View>

        <HeroRoster
          heroes={junaki}
          selectedId={izbran.hero_id}
          onSelect={izberiJunaka}
          rows={visinaOkna >= TWO_ROW_HEIGHT ? 2 : 1}
        />
      </ScrollView>
    );
  };

  return (
    <GestureHandlerRootView style={styles.root}>
      <ThemedView style={styles.container}>
        <ScreenHeader
          title="Heroes"
          subtitle={junaki.length > 0 ? `${steviloOdklenjenih} of ${junaki.length} unlocked` : undefined}
          onBack={() => usmerjevalnik.back()}
        />
        {!nalaganje && junaki.length > 0 && (
          <View style={[styles.coins, { top: insets.top + Spacing.md }]}>
            <CoinPill coins={kovanci} onPress={() => usmerjevalnik.push({ pathname: '/store', params: { tab: 'coins' } })} />
          </View>
        )}
        {vsebina()}
      </ThemedView>
      {/* It would open on top of any screen, so it waits until this one is in front again. */}
      <HeroPostSheet moment={vFokusu ? trenutek : null} onClose={() => setTrenutek(null)} />
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  coins: { position: 'absolute', right: Spacing.md },
  // Grows to fill whatever the rest leaves over; scrolls only if it all can't fit.
  content: { flexGrow: 1, gap: Spacing.sm + 4 },
  stage: { flexGrow: 1, minHeight: MIN_STAGE_HEIGHT },
  hint: { position: 'absolute', top: Spacing.sm, alignSelf: 'center' },
  details: { paddingHorizontal: Spacing.md, gap: Spacing.sm + 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  nameBlock: { flex: 1 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 16,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: AuroraColors.textFaint,
  },
  chipActive: { backgroundColor: AuroraColors.primary, borderColor: AuroraColors.primary },
  chipPressed: { backgroundColor: AuroraColors.surfaceStrong },
  levelRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  levelText: { minWidth: 62, fontVariant: ['tabular-nums'] },
  levelBar: { flex: 1, flexDirection: 'row', gap: 3 },
  levelStep: { flex: 1, height: 6, borderRadius: 2, backgroundColor: AuroraColors.surfaceStrong },
});
