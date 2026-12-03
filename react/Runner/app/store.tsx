/**
 * The in-app store: ZoneRuns Premium (subscription), coin packs
 * (consumable) and heroes (non-consumable, also unlockable with coins).
 *
 * Buying goes through useStore() (components/store-provider.tsx); this
 * screen only shows what's for sale and what you already own. Everything
 * shown as "owned" comes from the database, never from the phone, so it's
 * reloaded whenever the store credits something (entitlementVersion).
 */
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';

import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { useAmbientVariant } from '@/components/ambient-background';
import { GlassCard } from '@/components/ui/glass-card';
import { ScreenHeader } from '@/components/ui/screen-header';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { HeroSprite } from '@/components/hero-sprite';
import { useStore } from '@/components/store-provider';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import {
  COIN_PACKS,
  HERO_PRODUCTS,
  PREMIUM_PLANS,
  PRIVACY_URL,
  TERMS_URL,
} from '@/constants/store-products';
import { getMyHeroes, unlockHero, RARITY_COLORS } from '@/services/heroesService';
import { getCurrentUserStats } from '@/services/statsService';
import { getCurrentProfile } from '@/services/profileService';
import { MyHero } from '@/services/supabase';

const PREMIUM_PERKS = [
  { icon: 'figure.run', text: 'Unlimited Ghost Runs' },
  { icon: 'flame.fill', text: 'Hot zones heat map' },
  { icon: 'star.fill', text: 'Rainbow, gold and sparkle hex skins' },
  { icon: 'person.2.fill', text: 'Clans of up to 40 runners' },
];

export default function StoreScreen() {
  useAmbientVariant('default');
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const store = useStore();

  const [coins, setCoins] = useState(0);
  const [heroes, setHeroes] = useState<MyHero[]>([]);
  const [isPremium, setIsPremium] = useState(false);
  const [premiumExpiresAt, setPremiumExpiresAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [unlockingId, setUnlockingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [statsRes, heroList, profileRes] = await Promise.all([
        getCurrentUserStats(),
        getMyHeroes(),
        getCurrentProfile(),
      ]);
      setCoins(statsRes.success ? statsRes.stats?.coins ?? 0 : 0);
      setHeroes(heroList);
      setIsPremium(!!profileRes.profile?.is_premium);
      setPremiumExpiresAt(profileRes.profile?.premium_expires_at ?? null);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // Something was just credited (purchase, restore, recovered purchase).
  useEffect(() => {
    if (store.entitlementVersion > 0) load();
  }, [store.entitlementVersion, load]);

  const unlockWithCoins = (hero: MyHero) => {
    if (coins < hero.unlock_cost) {
      Alert.alert('Not enough coins', `${hero.name} costs ${hero.unlock_cost} coins and you have ${coins}.`);
      return;
    }
    Alert.alert(hero.name, `Unlock for ${hero.unlock_cost} coins?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unlock',
        onPress: async () => {
          setUnlockingId(hero.hero_id);
          const res = await unlockHero(hero.hero_id);
          setUnlockingId(null);
          if (res.success) load();
          else Alert.alert('Error', res.reason === 'not_enough_coins' ? 'Not enough coins.' : 'Something went wrong.');
        },
      },
    ]);
  };

  const priceOf = (productId: string) => store.prices[productId]?.displayPrice;

  return (
    <ThemedView style={styles.container}>
      <ScreenHeader title="Store" onBack={() => router.back()} />

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={AuroraColors.primary} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.xl }]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
              tintColor={AuroraColors.primary}
            />
          }
          showsVerticalScrollIndicator={false}>
          {/* ── balance ── */}
          <GlassCard style={styles.section}>
            <View style={styles.row}>
              <IconSymbol name="coins.fill" size={26} color={AuroraColors.accentAmber} />
              <View style={{ flex: 1 }}>
                <ThemedText type="h2">{coins}</ThemedText>
                <ThemedText type="bodySmall" variant="muted">Your coins</ThemedText>
              </View>
            </View>
          </GlassCard>

          {!store.isAvailable && (
            <GlassCard style={styles.section}>
              <ThemedText type="bodySmall" variant="muted">
                {Platform.OS === 'ios'
                  ? 'Connecting to the App Store…'
                  : 'Purchases are only available on iPhone for now.'}
              </ThemedText>
            </GlassCard>
          )}

          {/* ── premium ── */}
          <ThemedText type="h3" style={styles.sectionTitle}>ZoneRuns Premium</ThemedText>
          <GlassCard style={styles.section}>
            {PREMIUM_PERKS.map((perk) => (
              <View key={perk.text} style={[styles.row, styles.perkRow]}>
                <IconSymbol name={perk.icon} size={16} color={AuroraColors.accentAmber} />
                <ThemedText type="bodySmall">{perk.text}</ThemedText>
              </View>
            ))}

            {isPremium ? (
              <View style={styles.premiumActive}>
                <View style={styles.row}>
                  <IconSymbol name="crown.fill" size={18} color={AuroraColors.accentAmber} />
                  <ThemedText type="bodyBold">
                    {premiumExpiresAt
                      ? `Premium until ${new Date(premiumExpiresAt).toLocaleDateString()}`
                      : 'Premium is active'}
                  </ThemedText>
                </View>
                {premiumExpiresAt && (
                  <Pressable onPress={store.manageSubscription} hitSlop={8}>
                    <ThemedText type="link">Manage or cancel subscription</ThemedText>
                  </Pressable>
                )}
              </View>
            ) : (
              <View style={styles.planRow}>
                {PREMIUM_PLANS.map((plan) => (
                  <BuyTile
                    key={plan.productId}
                    title={plan.label}
                    subtitle={priceOf(plan.productId) ? `${priceOf(plan.productId)} / ${plan.period}` : '—'}
                    badge={plan.badge}
                    busy={store.purchasingId === plan.productId}
                    disabled={!store.isAvailable || !priceOf(plan.productId) || !!store.purchasingId}
                    onPress={() => store.buy(plan.productId)}
                  />
                ))}
              </View>
            )}

            <ThemedText type="caption" variant="muted" style={styles.legal}>
              Premium renews automatically at the price shown unless you cancel at least 24 hours before the
              end of the current period. Payment is charged to your Apple ID. You can manage or cancel it any
              time in your App Store account settings.
            </ThemedText>
            <View style={styles.legalLinks}>
              <Pressable onPress={() => Linking.openURL(TERMS_URL)} hitSlop={8}>
                <ThemedText type="caption" style={styles.legalLink}>Terms of Use</ThemedText>
              </Pressable>
              <Pressable onPress={() => Linking.openURL(PRIVACY_URL)} hitSlop={8}>
                <ThemedText type="caption" style={styles.legalLink}>Privacy Policy</ThemedText>
              </Pressable>
            </View>
          </GlassCard>

          {/* ── coins ── */}
          <ThemedText type="h3" style={styles.sectionTitle}>Coins</ThemedText>
          <View style={styles.packRow}>
            {COIN_PACKS.map((pack) => (
              <BuyTile
                key={pack.productId}
                icon="coins.fill"
                title={`${pack.coins}`}
                caption={pack.label}
                subtitle={priceOf(pack.productId) ?? '—'}
                badge={pack.badge}
                busy={store.purchasingId === pack.productId}
                disabled={!store.isAvailable || !priceOf(pack.productId) || !!store.purchasingId}
                onPress={() => store.buy(pack.productId)}
              />
            ))}
          </View>

          {/* ── heroes ── */}
          <ThemedText type="h3" style={styles.sectionTitle}>Heroes</ThemedText>
          {HERO_PRODUCTS.map(({ productId, heroSlug }) => {
            const hero = heroes.find((h) => h.slug === heroSlug);
            if (!hero) return null;
            const rarityColor = RARITY_COLORS[hero.rarity] ?? AuroraColors.textMuted;
            const price = priceOf(productId);
            return (
              <GlassCard key={productId} style={styles.heroCard}>
                <View style={styles.row}>
                  <HeroSprite slug={hero.slug} tier={hero.tier ?? 1} size={56} animated={hero.owned} />
                  <View style={{ flex: 1 }}>
                    <ThemedText type="bodyBold">{hero.name}</ThemedText>
                    <ThemedText type="caption" style={{ color: rarityColor, textTransform: 'capitalize' }}>
                      {hero.rarity}
                    </ThemedText>
                  </View>
                  {hero.owned ? (
                    <View style={styles.ownedChip}>
                      <IconSymbol name="checkmark" size={12} color={AuroraColors.success} />
                      <ThemedText type="caption" style={{ color: AuroraColors.success }}>Owned</ThemedText>
                    </View>
                  ) : (
                    <View style={styles.heroButtons}>
                      <Chip
                        label={price ?? '—'}
                        filled
                        busy={store.purchasingId === productId}
                        disabled={!store.isAvailable || !price || !!store.purchasingId}
                        onPress={() => store.buy(productId)}
                      />
                      <Chip
                        label={`${hero.unlock_cost} coins`}
                        icon="coins.fill"
                        busy={unlockingId === hero.hero_id}
                        disabled={!!unlockingId}
                        onPress={() => unlockWithCoins(hero)}
                      />
                    </View>
                  )}
                </View>
              </GlassCard>
            );
          })}
          <Pressable onPress={() => router.push('/heroes')} hitSlop={8} style={styles.moreHeroes}>
            <ThemedText type="link">See all heroes</ThemedText>
          </Pressable>

          {/* ── restore (App Review requires this button) ── */}
          <Pressable
            onPress={store.restore}
            disabled={!store.isAvailable || store.isRestoring}
            style={[styles.restore, (!store.isAvailable || store.isRestoring) && styles.disabled]}
            accessibilityRole="button">
            {store.isRestoring ? (
              <ActivityIndicator color={AuroraColors.text} size="small" />
            ) : (
              <IconSymbol name="arrow.clockwise" size={14} color={AuroraColors.text} />
            )}
            <ThemedText type="bodySmall">Restore purchases</ThemedText>
          </Pressable>
        </ScrollView>
      )}
    </ThemedView>
  );
}

function BuyTile({
  title,
  subtitle,
  caption,
  badge,
  icon,
  busy,
  disabled,
  onPress,
}: {
  title: string;
  subtitle: string;
  caption?: string;
  badge?: string;
  icon?: string;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${caption ?? title}, ${subtitle}`}
      style={({ pressed }) => [styles.tile, disabled && !busy && styles.disabled, pressed && styles.pressed]}>
      {badge && (
        <View style={styles.badge}>
          <ThemedText type="caption" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary}>
            {badge}
          </ThemedText>
        </View>
      )}
      {icon && <IconSymbol name={icon} size={22} color={AuroraColors.accentAmber} />}
      <ThemedText type="h3">{title}</ThemedText>
      {caption && <ThemedText type="caption" variant="muted">{caption}</ThemedText>}
      <View style={styles.tilePrice}>
        {busy ? (
          <ActivityIndicator size="small" color={AuroraColors.onPrimary} />
        ) : (
          <ThemedText type="bodySmall" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary}>
            {subtitle}
          </ThemedText>
        )}
      </View>
    </Pressable>
  );
}

function Chip({
  label,
  icon,
  filled,
  busy,
  disabled,
  onPress,
}: {
  label: string;
  icon?: string;
  filled?: boolean;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const color = filled ? AuroraColors.onPrimary : AuroraColors.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.chip,
        filled ? styles.chipFilled : styles.chipOutline,
        disabled && !busy && styles.disabled,
        pressed && styles.pressed,
      ]}>
      {busy ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <>
          {icon && <IconSymbol name={icon} size={11} color={color} />}
          <ThemedText type="caption" lightColor={color} darkColor={color}>
            {label}
          </ThemedText>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: Spacing.md },
  section: { marginBottom: Spacing.md },
  sectionTitle: { marginTop: Spacing.sm, marginBottom: Spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  perkRow: { marginBottom: 8 },
  premiumActive: { marginTop: Spacing.sm, gap: Spacing.xs },
  planRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm },
  packRow: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.md },
  legal: { marginTop: Spacing.sm, lineHeight: 16 },
  legalLinks: { flexDirection: 'row', gap: Spacing.md, marginTop: Spacing.xs },
  legalLink: { textDecorationLine: 'underline', color: AuroraColors.textMuted },
  tile: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
    paddingHorizontal: 6,
    borderRadius: BorderRadius.large,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.surfaceSolid,
  },
  tilePrice: {
    marginTop: 6,
    minHeight: 30,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.primary,
  },
  badge: {
    position: 'absolute',
    top: -9,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.accentAmber,
  },
  heroCard: { marginBottom: Spacing.sm },
  heroButtons: { gap: 6, alignItems: 'stretch' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minWidth: 92,
    minHeight: 32,
    paddingHorizontal: 10,
    borderRadius: BorderRadius.full,
  },
  chipFilled: { backgroundColor: AuroraColors.primary },
  chipOutline: { borderWidth: 1, borderColor: AuroraColors.border },
  ownedChip: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  moreHeroes: { alignSelf: 'center', marginVertical: Spacing.sm },
  restore: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: Spacing.md,
    minHeight: 44,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: AuroraColors.border,
  },
  disabled: { opacity: 0.45 },
  pressed: { transform: [{ scale: 0.97 }] },
});
