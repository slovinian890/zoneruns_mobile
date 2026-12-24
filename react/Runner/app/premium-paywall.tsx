/**
 * The Premium paywall — where every locked feature in the app sends you
 * (ghost run's daily cap, the hot zones heat map, animated hex skins, clan
 * size, …), instead of a plain Alert. One place that makes the full case for
 * Premium, so it always looks the same no matter which lock you tapped.
 *
 * A frosted-glass popup over the screen you came from. It's a transparentModal
 * with `animation: 'none'` (app/_layout.tsx) because the blur, scrim and card
 * all follow one `progress` value here: a native fade would put the BlurView
 * inside a half-transparent parent, where iOS stops drawing the blur.
 *
 * It keeps its own close button, per App Review's requirement that a paywall
 * reachable outside Settings must have a visible way out. Buying goes through
 * the same useStore() as app/store.tsx; this screen just reloads is_premium
 * when entitlementVersion bumps so it can swap the plan picker for a "you're
 * in" state after a successful buy.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { BlurView } from 'expo-blur';
import * as Haptics from '@/services/haptics';
import Animated, {
  Easing,
  ReduceMotion,
  interpolate,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { PremiumEmblem } from '@/components/premium-emblem';
import { ThemedText, type ThemedTextProps } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { GradientButton } from '@/components/ui/gradient-button';
import { useStore } from '@/components/store-provider';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { PREMIUM_PERKS, PREMIUM_PLANS, PRIVACY_URL, TERMS_URL, type PremiumPlan } from '@/constants/store-products';
import { getCurrentProfile } from '@/services/profileService';

const AnimatedBlurView = Animated.createAnimatedComponent(BlurView);

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const ENTER_MS = 300;
const EXIT_MS = 180;
const BACKDROP_BLUR = 55;

const CARD_RADIUS = 32;
const CARD_MAX_WIDTH = 400;
// Past this text size two plans no longer fit next to each other.
const STACK_PLANS_FONT_SCALE = 1.3;
// iPhone SE-sized screens: tighter spacing, so the whole popup fits without scrolling.
const COMPACT_HEIGHT = 720;

// Android can only blur the screen behind from version 12 (see app/_layout.tsx).
// Older phones get a nearly solid card, so what's behind never fights the text.
const CAN_BLUR_BACKDROP = Platform.OS !== 'android' || Platform.Version >= 31;

/** Secondary text. The usual textMuted is too dim on glass over the light run map. */
function SoftText(props: ThemedTextProps) {
  return <ThemedText lightColor={AuroraColors.primaryPressed} darkColor={AuroraColors.primaryPressed} {...props} />;
}

/** The card's glass: a soft light falling from the top, and an iridescent hairline rim. */
function GlassSheen({ width, height }: { width: number; height: number }) {
  if (width === 0 || height === 0) return null;
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id="sheen" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor={AuroraColors.primary} stopOpacity={0.14} />
          <Stop offset="45%" stopColor={AuroraColors.primary} stopOpacity={0.05} />
          <Stop offset="100%" stopColor={AuroraColors.primary} stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id="rim" x1="0%" y1="0%" x2="100%" y2="100%">
          <Stop offset="0%" stopColor={AuroraColors.zoneMine} stopOpacity={0.75} />
          <Stop offset="22%" stopColor={AuroraColors.primary} stopOpacity={0.5} />
          <Stop offset="50%" stopColor={AuroraColors.primary} stopOpacity={0.1} />
          <Stop offset="78%" stopColor={AuroraColors.accentAmber} stopOpacity={0.3} />
          <Stop offset="100%" stopColor={AuroraColors.danger} stopOpacity={0.65} />
        </LinearGradient>
      </Defs>
      <Rect
        x={0.5}
        y={0.5}
        width={width - 1}
        height={height - 1}
        rx={CARD_RADIUS - 0.5}
        fill="url(#sheen)"
        stroke="url(#rim)"
        strokeWidth={1}
      />
    </Svg>
  );
}

export default function PremiumPaywallScreen() {
  const insets = useSafeAreaInsets();
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const router = useRouter();
  const store = useStore();
  // Which locked feature sent the viewer here, if any — leads the headline.
  const { feature } = useLocalSearchParams<{ feature?: string }>();

  const [isPremium, setIsPremium] = useState(false);
  const [premiumExpiresAt, setPremiumExpiresAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [cardSize, setCardSize] = useState({ width: 0, height: 0 });
  // Defaults to the badged plan (Yearly, "Save 37%") — the recommended option
  // should be pre-selected, not make the viewer hunt for the best deal.
  const [selectedPlanId, setSelectedPlanId] = useState<string>(
    () => PREMIUM_PLANS.find((p) => p.badge)?.productId ?? PREMIUM_PLANS[0].productId
  );

  // ── opening and closing ──
  const progress = useSharedValue(0);
  const isClosing = useRef(false);

  useEffect(() => {
    // The fade itself stays on with Reduce Motion; only the card's movement is dropped (cardStyle).
    progress.set(withTiming(1, { duration: ENTER_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.Never }));
  }, [progress]);

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

  const close = useCallback(() => {
    if (isClosing.current) return;
    isClosing.current = true;
    progress.set(
      withTiming(0, { duration: EXIT_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.Never }, () => {
        scheduleOnRN(leave);
      })
    );
  }, [leave, progress]);

  const blurProps = useAnimatedProps(() => ({ intensity: progress.get() * BACKDROP_BLUR }));
  const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const cardStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: reducedMotion
      ? []
      : [
          { translateY: interpolate(progress.get(), [0, 1], [20, 0]) },
          { scale: interpolate(progress.get(), [0, 1], [0.96, 1]) },
        ],
  }));

  // ── entitlement ──
  const load = useCallback(async () => {
    const { profile } = await getCurrentProfile();
    setIsPremium(!!profile?.is_premium);
    setPremiumExpiresAt(profile?.premium_expires_at ?? null);
    setLoading(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const backPress = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      return () => backPress.remove();
    }, [load, close])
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
  // Waits for `loading` too, so someone who already has Premium can't tap
  // Subscribe in the moment before their status arrives.
  const ctaDisabled = loading || !store.isAvailable || !priceOf(selectedPlan.productId) || !!store.purchasingId;

  const selectPlan = (productId: string) => {
    if (productId === selectedPlanId) return;
    Haptics.selectionAsync();
    setSelectedPlanId(productId);
  };

  const onCardLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setCardSize({ width, height });
  };

  const compact = windowHeight < COMPACT_HEIGHT;
  const stackPlans = fontScale > STACK_PLANS_FONT_SCALE;
  const verticalMargin = { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + Spacing.sm };
  const maxCardHeight = windowHeight - verticalMargin.paddingTop - verticalMargin.paddingBottom;

  return (
    <View style={styles.container}>
      {Platform.OS !== 'android' && (
        <AnimatedBlurView tint="dark" animatedProps={blurProps} style={StyleSheet.absoluteFill} />
      )}
      <Animated.View style={[StyleSheet.absoluteFill, styles.scrim, scrimStyle]} />
      {/* The close button already covers this for screen readers. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} />

      <View style={[styles.frame, verticalMargin]} pointerEvents="box-none">
        <Animated.View
          style={[styles.card, !CAN_BLUR_BACKDROP && styles.cardSolid, { maxHeight: maxCardHeight }, cardStyle]}
          onLayout={onCardLayout}
          accessibilityViewIsModal>
          <GlassSheen width={cardSize.width} height={cardSize.height} />

          <ScrollView
            contentContainerStyle={styles.content}
            alwaysBounceVertical={false}
            showsVerticalScrollIndicator={false}>
            <View style={compact && styles.emblemCompact}>
              <PremiumEmblem />
            </View>

            <ThemedText type="h2" style={styles.title} accessibilityRole="header">
              <ThemedText type="h2" style={styles.titleLight}>ZoneRuns </ThemedText>
              Premium
            </ThemedText>
            {feature && (
              <SoftText type="bodySmall" style={styles.subtitle}>
                {feature} and more
              </SoftText>
            )}

            {/* ── perks: one icon + a short line each, no descriptions, no card ── */}
            <View style={[styles.perks, compact && styles.perksCompact]}>
              {PREMIUM_PERKS.map((perk) => (
                <View key={perk.text} style={styles.perkRow}>
                  <View style={styles.perkIcon}>
                    <IconSymbol name={perk.icon} size={17} color={AuroraColors.primary} />
                  </View>
                  <ThemedText style={styles.perkText}>{perk.text}</ThemedText>
                </View>
              ))}
            </View>

            {/* ── plans / already subscribed ── */}
            {isPremium ? (
              <>
                <View style={styles.active}>
                  <ThemedText type="bodyBold">
                    {premiumExpiresAt
                      ? `Premium until ${new Date(premiumExpiresAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}`
                      : 'Premium is active'}
                  </ThemedText>
                  <Pressable onPress={store.manageSubscription} hitSlop={12} accessibilityRole="button">
                    <SoftText type="bodySmall">Manage or cancel subscription</SoftText>
                  </Pressable>
                </View>
                <GradientButton label="Done" icon="checkmark" onPress={close} />
              </>
            ) : (
              <>
                <View style={[styles.plans, stackPlans && styles.plansStacked]} accessibilityRole="radiogroup">
                  {PREMIUM_PLANS.map((plan) => {
                    const selected = plan.productId === selectedPlanId;
                    const price = priceOf(plan.productId);
                    return (
                      <Pressable
                        key={plan.productId}
                        onPress={() => selectPlan(plan.productId)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`${plan.label}, ${price ?? 'price unavailable'} per ${plan.period}${plan.badge ? `, ${plan.badge}` : ''}`}
                        style={[styles.plan, !stackPlans && styles.planSideBySide, selected && styles.planSelected]}>
                        <View style={styles.planHeader}>
                          <ThemedText type="bodySmall">{plan.label}</ThemedText>
                          {plan.badge && (
                            <ThemedText
                              type="caption"
                              lightColor={AuroraColors.accentAmber}
                              darkColor={AuroraColors.accentAmber}
                              style={styles.planBadge}>
                              {plan.badge}
                            </ThemedText>
                          )}
                        </View>
                        <ThemedText type="h3" numberOfLines={1} adjustsFontSizeToFit style={styles.planPrice}>
                          {price ?? '–'}
                        </ThemedText>
                        <SoftText type="caption">per {plan.period}</SoftText>
                      </Pressable>
                    );
                  })}
                </View>

                {/* Deliberately no price on the button — the plans above already show it. */}
                <GradientButton
                  label="Subscribe"
                  icon="crown.fill"
                  onPress={() => store.buy(selectedPlan.productId)}
                  disabled={ctaDisabled}
                  busy={store.purchasingId === selectedPlan.productId}
                />

                {!store.isAvailable && (
                  <SoftText type="caption" style={styles.storeNotice}>
                    {Platform.OS === 'ios'
                      ? 'Connecting to the App Store…'
                      : 'Purchases are only available on iPhone for now.'}
                  </SoftText>
                )}

                <View style={styles.links}>
                  <Pressable onPress={store.restore} disabled={store.isRestoring} hitSlop={14} accessibilityRole="button">
                    <SoftText type="caption">
                      {store.isRestoring ? 'Restoring…' : 'Restore Purchases'}
                    </SoftText>
                  </Pressable>
                  <Pressable onPress={() => Linking.openURL(TERMS_URL)} hitSlop={14} accessibilityRole="link">
                    <SoftText type="caption">Terms of Use</SoftText>
                  </Pressable>
                  <Pressable onPress={() => Linking.openURL(PRIVACY_URL)} hitSlop={14} accessibilityRole="link">
                    <SoftText type="caption">Privacy Policy</SoftText>
                  </Pressable>
                </View>
              </>
            )}
          </ScrollView>

          <Pressable
            onPress={close}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close"
            style={styles.closeBtn}>
            <IconSymbol name="xmark" size={13} color={AuroraColors.text} />
          </Pressable>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrim: { backgroundColor: AuroraColors.bg + '80' },
  frame: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.md },
  card: {
    width: '100%',
    maxWidth: CARD_MAX_WIDTH,
    borderRadius: CARD_RADIUS,
    overflow: 'hidden',
    // As see-through as it can get while small text stays readable over the light run map.
    backgroundColor: AuroraColors.bgElevated + '99',
  },
  cardSolid: { backgroundColor: AuroraColors.bgElevated + 'F5' },
  content: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.md },
  emblemCompact: { marginVertical: -Spacing.sm },
  closeBtn: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.surface,
  },
  // Thin + semibold in one line is the whole lockup; no color, no extra mark.
  title: { textAlign: 'center' },
  titleLight: { fontWeight: '300' },
  subtitle: { textAlign: 'center', marginTop: Spacing.xs },
  perks: { gap: 14, marginTop: Spacing.lg - Spacing.xs, marginBottom: Spacing.lg - Spacing.xs, paddingHorizontal: Spacing.xs },
  perksCompact: { gap: Spacing.sm, marginTop: Spacing.md - 2, marginBottom: Spacing.md - 2 },
  perkRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  perkIcon: { width: 24, alignItems: 'center' },
  perkText: { flex: 1 },
  plans: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.sm + Spacing.xs },
  plansStacked: { flexDirection: 'column' },
  plan: {
    padding: 14,
    borderRadius: BorderRadius.large + 2,
    borderWidth: 1.5,
    borderColor: AuroraColors.border,
  },
  planSideBySide: { flex: 1 },
  planSelected: { borderColor: AuroraColors.primary, backgroundColor: AuroraColors.primarySoft },
  planHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' },
  planBadge: { fontWeight: '600' },
  planPrice: { marginTop: Spacing.xs },
  active: { alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.md },
  storeNotice: { textAlign: 'center', marginTop: Spacing.sm },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: Spacing.md,
    rowGap: Spacing.sm,
    marginTop: Spacing.md,
  },
});
