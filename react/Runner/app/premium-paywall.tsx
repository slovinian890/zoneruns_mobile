/**
 * The Premium popup, where every locked feature in the app sends you. It opens
 * with the thing that was tapped: its picture, what it does and, when a limit
 * is used up, how to go on for free. Everything else in Premium is one small
 * row below. Open it with askForPremium() (services/premiumRequest.ts).
 *
 * It's a transparentModal without a native animation (app/_layout.tsx),
 * because the sheet animates itself and the blur behind it.
 *
 * Buying goes through useStore(). Once the server says they have Premium, the
 * popup closes and what they wanted is turned on. App Review wants the price,
 * the renewal, Restore, the terms, the privacy policy and a visible way to
 * close it on this screen.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LeadPicture } from '@/components/premium/lead-picture';
import { leadWords, otherPerks } from '@/components/premium/premium-leads';
import { PlanPicker } from '@/components/premium/plan-picker';
import { useStore } from '@/components/store-provider';
import { ThemedText } from '@/components/themed-text';
import { BottomSheet, type BottomSheetHandle } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { GradientButton } from '@/components/ui/gradient-button';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { PRIVACY_URL, TERMS_URL, YEARLY_PLAN } from '@/constants/store-products';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { finishPremiumRequest, type PremiumLead } from '@/services/premiumRequest';
import { getCurrentProfile } from '@/services/profileService';
import { showSuccess } from '@/services/toast';

/** On a phone the size of an iPhone SE the picture gives way, so the button stays in sight. */
const COMPACT_HEIGHT = 720;

const formatDate = (date: string) =>
  new Date(date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

function SmallLink({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={14} accessibilityRole="button">
      <ThemedText type="caption" variant="secondary">{label}</ThemedText>
    </Pressable>
  );
}

export default function PremiumPaywallScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const store = useStore();
  const { lead, pick, coins } = useLocalSearchParams<{ lead?: PremiumLead; pick?: string; coins?: string }>();
  const words = leadWords(lead, pick, Number(coins) || undefined);

  const [width, setWidth] = useState(0);
  const [plan, setPlan] = useState(YEARLY_PLAN);
  // Null until it's known, so nobody who already has Premium can buy it again.
  const [isPremium, setIsPremium] = useState<boolean | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);

  const sheet = useRef<BottomSheetHandle>(null);
  const turnItOn = useRef(false);
  const close = () => sheet.current?.close();
  const closeAndTurnOn = useCallback(() => {
    turnItOn.current = true;
    sheet.current?.close();
  }, []);

  const loadStatus = useCallback(async () => {
    const { success, profile } = await getCurrentProfile();
    if (success) setExpiresAt(profile?.premium_expires_at ?? null);
    const hasPremium = !!profile?.is_premium;
    setIsPremium(hasPremium);
    return hasPremium;
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // A purchase or a restore just finished.
  const creditedAtOpen = useRef(store.entitlementVersion);
  useEffect(() => {
    if (store.entitlementVersion === creditedAtOpen.current) return;
    void loadStatus().then((hasPremium) => {
      if (hasPremium) closeAndTurnOn();
    });
  }, [store.entitlementVersion, loadStatus, closeAndTurnOn]);

  const onClosed = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
    if (turnItOn.current) showSuccess(words.unlocked.title, words.unlocked.text);
    finishPremiumRequest(turnItOn.current);
  };

  const price = store.prices[plan.productId]?.displayPrice;
  const didPricesFail = store.isSupported && !store.isLoadingPrices && !price;

  const renderOffer = () => {
    if (!store.isSupported) {
      return (
        <>
          <ThemedText type="bodySmall" variant="secondary" style={styles.centered}>
            For now you can only get Premium on an iPhone. It then works on all your phones.
          </ThemedText>
          <Button label={words.freeWay ?? 'OK'} onPress={close} />
        </>
      );
    }
    if (didPricesFail) {
      return (
        <>
          <View style={styles.problem} accessibilityLiveRegion="polite">
            <ThemedText type="bodyBold" style={styles.centered}>The prices didn’t load</ThemedText>
            <ThemedText type="bodySmall" variant="secondary" style={styles.centered}>Check your internet. Nothing was bought.</ThemedText>
          </View>
          <Button label="Try again" onPress={store.reloadPrices} />
          {words.freeWay && <Button label={words.freeWay} variant="secondary" onPress={close} />}
        </>
      );
    }
    return (
      <>
        <PlanPicker selected={plan} onSelect={setPlan} prices={store.prices} />
        <GradientButton
          label={price ? `Get Premium for ${price} a ${plan.period}` : 'Get Premium'}
          icon="crown.fill"
          onPress={() => void store.buy(plan.productId)}
          disabled={!price || isPremium === null || store.isRestoring}
          busy={store.purchasingId === plan.productId}
        />
        {words.freeWay && <Button label={words.freeWay} variant="secondary" onPress={close} />}
        <ThemedText type="caption" variant="secondary" style={styles.centered}>
          Renews every {plan.period} until you cancel. You can cancel in your App Store settings, up to 24 hours before it renews.
        </ThemedText>
      </>
    );
  };

  return (
    <View style={styles.screen}>
      <BottomSheet
        ref={sheet}
        onClosed={onClosed}
        blurBehind
        contentContainerStyle={{ paddingBottom: insets.bottom + Spacing.md }}
        overlay={
          <Pressable onPress={close} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close" style={styles.closeButton}>
            <IconSymbol name="xmark" size={14} color={AuroraColors.text} />
          </Pressable>
        }>
        <View onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
          <LeadPicture lead={lead} pick={pick} width={width} height={windowHeight < COMPACT_HEIGHT ? 120 : 176} />
        </View>

        <View style={styles.body}>
          <View style={styles.words}>
            <ThemedText type="h2" style={styles.centered} accessibilityRole="header">{words.title}</ThemedText>
            <ThemedText variant="secondary" style={styles.centered}>{words.text}</ThemedText>
          </View>

          <View style={styles.perks}>
            {otherPerks(lead).map(({ key, icon, name }) => (
              <View key={key} style={styles.perk}>
                <IconSymbol name={icon} size={17} color={AuroraColors.text} />
                <ThemedText type="caption" style={styles.centered} maxFontSizeMultiplier={1.4}>{name}</ThemedText>
              </View>
            ))}
          </View>

          {isPremium ? (
            <>
              <ThemedText type="bodyBold" style={styles.centered}>
                {expiresAt ? `You have Premium until ${formatDate(expiresAt)}` : 'You have Premium'}
              </ThemedText>
              <Button label="Done" onPress={closeAndTurnOn} />
              <Button label="Manage or cancel" variant="ghost" onPress={() => void store.manageSubscription()} />
            </>
          ) : (
            renderOffer()
          )}

          <View style={styles.links}>
            {store.isSupported && (
              <SmallLink
                label={store.isRestoring ? 'Restoring…' : 'Restore purchases'}
                onPress={() => void store.restore()}
                disabled={store.isRestoring || !!store.purchasingId}
              />
            )}
            <SmallLink label="Terms of Use" onPress={() => void Linking.openURL(TERMS_URL)} />
            <SmallLink label="Privacy Policy" onPress={() => void Linking.openURL(PRIVACY_URL)} />
          </View>
        </View>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  body: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, gap: Spacing.sm + 4 },
  words: { gap: 4 },
  centered: { textAlign: 'center' },
  perks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 },
  perk: {
    // Three in a row, whatever the width. One left over stays in the middle.
    width: '31.5%',
    alignItems: 'center',
    gap: 3,
    paddingVertical: Spacing.sm - 2,
    paddingHorizontal: 4,
    borderRadius: BorderRadius.card,
    backgroundColor: AuroraColors.surface,
  },
  problem: { gap: 2, padding: Spacing.md - 4, borderRadius: BorderRadius.large, backgroundColor: AuroraColors.surface },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: Spacing.md, rowGap: Spacing.sm, paddingTop: 2 },
  closeButton: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.chrome,
  },
});
