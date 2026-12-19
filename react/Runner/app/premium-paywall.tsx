/**
 * The Premium paywall — where every locked feature in the app sends you
 * (ghost run's daily cap, the hot zones heat map, animated hex skins, clan
 * size, …), instead of a plain Alert. One place that makes the full case for
 * Premium, so it always looks the same no matter which lock you tapped.
 *
 * Presented as a modal (app/_layout.tsx) with its own close button, per App
 * Review's requirement that a paywall reachable outside Settings must have a
 * visible way out. Buying goes through the same useStore() as app/store.tsx;
 * this screen just reloads is_premium when entitlementVersion bumps so it
 * can swap the plan picker for a "you're in" state after a successful buy.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import Svg, { Defs, RadialGradient, Circle, Stop } from 'react-native-svg';

import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { useAmbientVariant } from '@/components/ambient-background';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { GradientButton } from '@/components/ui/gradient-button';
import { useStore } from '@/components/store-provider';
import { AuroraColors, BorderRadius, Shadows, Spacing } from '@/constants/theme';
import { PREMIUM_PERKS, PREMIUM_PLANS, PRIVACY_URL, TERMS_URL, type PremiumPlan } from '@/constants/store-products';
import { getCurrentProfile } from '@/services/profileService';

// One accent per perk row, cycling through the app's existing atmosphere
// spectrum (never a flat brand fill — see constants/theme.ts) so the perk
// list itself carries a bit of the "premium" feeling instead of four
// identical amber icons.
const PERK_ACCENTS = [AuroraColors.accentAmber, AuroraColors.zoneMine, AuroraColors.accentTerracotta, AuroraColors.accentForest];

const HALO_SIZE = 128;

export default function PremiumPaywallScreen() {
  useAmbientVariant('default');
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const store = useStore();
  // Which locked feature sent the viewer here, if any — leads the headline.
  const { feature } = useLocalSearchParams<{ feature?: string }>();

  const [isPremium, setIsPremium] = useState(false);
  const [premiumExpiresAt, setPremiumExpiresAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Defaults to the badged plan (Yearly, "Save 37%") — the recommended option
  // should be pre-selected, not make the viewer hunt for the best deal.
  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    () => PREMIUM_PLANS.find((p) => p.badge)?.productId ?? PREMIUM_PLANS[0].productId
  );

  const load = useCallback(async () => {
    const { profile } = await getCurrentProfile();
    setIsPremium(!!profile?.is_premium);
    setPremiumExpiresAt(profile?.premium_expires_at ?? null);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  // A purchase just credited — reload so a successful buy swaps the plan
  // picker below for the "you're in" state.
  useEffect(() => {
    if (store.entitlementVersion > 0) load();
  }, [store.entitlementVersion, load]);

  const priceOf = (productId: string) => store.prices[productId]?.displayPrice;

  const selectedPlan = useMemo<PremiumPlan>(
    () => PREMIUM_PLANS.find((p) => p.productId === selectedPlanId) ?? PREMIUM_PLANS[0],
    [selectedPlanId]
  );
  const selectedPrice = priceOf(selectedPlan.productId);
  // Deliberately no price here — the plan cards above already show it; the
  // button just confirms the action, it doesn't restate the number.
  const ctaLabel = 'Subscribe';
  const ctaDisabled = !store.isAvailable || !selectedPrice || !!store.purchasingId;

  return (
    <ThemedView style={styles.container}>
      <Pressable
        onPress={() => router.back()}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Close"
        style={[styles.closeBtn, { top: insets.top + Spacing.sm }]}>
        <IconSymbol name="xmark" size={18} color={AuroraColors.text} />
      </Pressable>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={AuroraColors.primary} />
        </View>
      ) : (
        <View style={[styles.content, { paddingTop: insets.top + Spacing.lg, paddingBottom: insets.bottom + Spacing.md }]}>
          {/* ── hero ── */}
          <View style={styles.hero}>
            <View style={styles.haloWrap}>
              <Svg width={HALO_SIZE} height={HALO_SIZE} style={StyleSheet.absoluteFill}>
                <Defs>
                  <RadialGradient id="crownHalo" cx="50%" cy="50%" r="50%">
                    <Stop offset="0%" stopColor={AuroraColors.accentAmber} stopOpacity={0.45} />
                    <Stop offset="55%" stopColor={AuroraColors.accentAmber} stopOpacity={0.14} />
                    <Stop offset="100%" stopColor={AuroraColors.accentAmber} stopOpacity={0} />
                  </RadialGradient>
                </Defs>
                <Circle cx={HALO_SIZE / 2} cy={HALO_SIZE / 2} r={HALO_SIZE / 2} fill="url(#crownHalo)" />
              </Svg>
              <View style={styles.crownBadge}>
                <IconSymbol name="crown.fill" size={24} color={AuroraColors.accentAmber} />
              </View>
            </View>
            <ThemedText type="h1" style={styles.heroTitle}>ZoneRuns Premium</ThemedText>
            {feature && (
              <ThemedText type="bodySmall" variant="muted" style={styles.heroSubtitle}>
                {feature} is a Premium feature.
              </ThemedText>
            )}
          </View>

          {/* ── perks: one icon + a short line each, no descriptions, no card ── */}
          <View style={styles.perksList}>
            {PREMIUM_PERKS.map((perk, i) => (
              <View key={perk.text} style={styles.perkRow}>
                <IconSymbol name={perk.icon} size={30} color={PERK_ACCENTS[i % PERK_ACCENTS.length]} />
                <ThemedText type="bodyBold" style={styles.perkText}>{perk.text}</ThemedText>
              </View>
            ))}
          </View>

          {!store.isAvailable && (
            <GlassCard style={styles.section} padding={Spacing.sm}>
              <ThemedText type="caption" variant="muted">
                {Platform.OS === 'ios'
                  ? 'Connecting to the App Store…'
                  : 'Purchases are only available on iPhone for now.'}
              </ThemedText>
            </GlassCard>
          )}

          {/* small fixed gap, not a growing spacer — the bigger perk text above
              now carries the weight that used to be dead empty space here */}
          <View style={styles.perksGap} />

          {/* ── plans / already subscribed ── */}
          {isPremium ? (
            <GlassCard style={styles.section}>
              <View style={styles.activeRow}>
                <IconSymbol name="crown.fill" size={18} color={AuroraColors.accentAmber} />
                <ThemedText type="bodyBold">
                  {premiumExpiresAt
                    ? `Premium until ${new Date(premiumExpiresAt).toLocaleDateString()}`
                    : 'Premium is active'}
                </ThemedText>
              </View>
              <Pressable onPress={store.manageSubscription} hitSlop={8}>
                <ThemedText type="link">Manage or cancel subscription</ThemedText>
              </Pressable>
            </GlassCard>
          ) : (
            <View style={styles.planList}>
              {PREMIUM_PLANS.map((plan) => {
                const selected = plan.productId === selectedPlanId;
                return (
                  <Pressable
                    key={plan.productId}
                    onPress={() => setSelectedPlanId(plan.productId)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={`${plan.label}, ${priceOf(plan.productId) ?? 'price unavailable'} per ${plan.period}`}
                    style={[styles.planOption, selected && styles.planOptionSelected, selected && Shadows.glowPrimary]}>
                    {plan.badge && (
                      <View style={styles.planRibbon}>
                        <ThemedText
                          type="caption"
                          lightColor={AuroraColors.onPrimary}
                          darkColor={AuroraColors.onPrimary}
                          style={styles.planRibbonText}>
                          {plan.badge}
                        </ThemedText>
                      </View>
                    )}
                    <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
                      {selected && <View style={styles.radioInner} />}
                    </View>
                    <View style={styles.planOptionText}>
                      <ThemedText type="bodyBold">{plan.label}</ThemedText>
                      <ThemedText type="h3">
                        {priceOf(plan.productId) ? `${priceOf(plan.productId)} / ${plan.period}` : 'Loading price…'}
                      </ThemedText>
                    </View>
                  </Pressable>
                );
              })}

              <GradientButton
                label={ctaLabel}
                icon="crown.fill"
                onPress={() => store.buy(selectedPlan.productId)}
                disabled={ctaDisabled}
                busy={store.purchasingId === selectedPlan.productId}
                style={styles.subscribeButton}
              />
            </View>
          )}

          {isPremium ? (
            <GradientButton label="Done" icon="checkmark" onPress={() => router.back()} style={styles.doneButton} />
          ) : (
            <View style={styles.legalLinks}>
              <Pressable onPress={() => Linking.openURL(TERMS_URL)} hitSlop={8}>
                <ThemedText type="caption" style={styles.legalLink}>Terms of Use</ThemedText>
              </Pressable>
              <Pressable onPress={() => Linking.openURL(PRIVACY_URL)} hitSlop={8}>
                <ThemedText type="caption" style={styles.legalLink}>Privacy Policy</ThemedText>
              </Pressable>
            </View>
          )}
        </View>
      )}
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'transparent' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { flex: 1, paddingHorizontal: Spacing.lg },
  closeBtn: {
    position: 'absolute',
    right: Spacing.md,
    zIndex: 1,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.surfaceStrong,
    borderWidth: 1,
    borderColor: AuroraColors.border,
  },
  hero: { alignItems: 'center', marginBottom: Spacing.md },
  haloWrap: {
    width: HALO_SIZE,
    height: HALO_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  crownBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.surfaceSolid,
    borderWidth: 1.5,
    borderColor: AuroraColors.accentAmber + '80',
  },
  heroTitle: { textAlign: 'center' },
  heroSubtitle: { textAlign: 'center', marginTop: Spacing.xs, paddingHorizontal: Spacing.md },
  section: { marginBottom: Spacing.md },
  perksList: { gap: Spacing.md, paddingHorizontal: Spacing.md },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  perkText: { flex: 1 },
  perksGap: { height: Spacing.xl },
  activeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.sm },
  planList: { gap: Spacing.sm, marginBottom: Spacing.md },
  planOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: BorderRadius.large,
    borderWidth: 1.5,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.surfaceSolid,
  },
  planOptionSelected: {
    borderColor: AuroraColors.accentAmber,
    backgroundColor: AuroraColors.primarySoft,
  },
  planRibbon: {
    position: 'absolute',
    top: -9,
    right: Spacing.md,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.accentAmber,
  },
  planRibbonText: { fontWeight: '600' },
  // gap:2 -> 1 keeps label/price tight now that price is a bigger h3
  planOptionText: { flex: 1, gap: 1 },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: AuroraColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterSelected: { borderColor: AuroraColors.primary },
  radioInner: { width: 12, height: 12, borderRadius: 6, backgroundColor: AuroraColors.primary },
  subscribeButton: { marginTop: Spacing.xs },
  doneButton: { marginBottom: Spacing.md },
  legalLinks: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.md, marginTop: Spacing.md, marginBottom: Spacing.sm },
  legalLink: { textDecorationLine: 'underline', color: AuroraColors.textMuted },
});
