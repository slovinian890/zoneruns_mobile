import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, ScrollView, StyleSheet, View, type ViewStyle } from 'react-native';
import { useRouter, useSegments } from 'expo-router';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { TourSpotlight } from '@/components/tour/tour-spotlight';
import { TOUR_STEPS, TOUR_TABS, type TourTab } from '@/components/tour/tour-steps';
import { findTarget, type Spot } from '@/components/tour/tour-targets';
import { Button } from '@/components/ui/button';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Shadows, Spacing } from '@/constants/theme';

/** A tab moves while it opens, so its buttons are only looked for after that. */
const TAB_OPENS_MS = 350;
/** Buttons can appear late or move when their page has loaded. */
const LOOK_AGAIN_MS = 400;
/** Between the button and the edge of the light, and from there to the text. */
const LIGHT_PADDING = 6;
const CARD_GAP = 12;

const isSameSpot = (a: Spot | null, b: Spot | null) =>
  a === b || (!!a && !!b && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width) + Math.abs(a.height - b.height) < 1);

const withPadding = ({ x, y, width, height }: Spot): Spot => ({
  x: x - LIGHT_PADDING,
  y: y - LIGHT_PADDING,
  width: width + LIGHT_PADDING * 2,
  height: height + LIGHT_PADDING * 2,
});

/** On the side of the button with more room, or in the middle without a button. */
export function cardPlace(spot: Spot | null, height: number, insets: { top: number; bottom: number }): ViewStyle {
  const top = insets.top + Spacing.sm;
  const bottom = insets.bottom + Spacing.sm;
  if (!spot) return { top, bottom, justifyContent: 'center' };
  return spot.y + spot.height / 2 > height / 2
    ? { top, bottom: height - spot.y + CARD_GAP, justifyContent: 'flex-end' }
    : { top: spot.y + spot.height + CARD_GAP, bottom, justifyContent: 'flex-start' };
}

/** Goes through the tabs and lights up one button at a time. */
export function TourGuide({ onEnd }: { onEnd: () => void }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [group, tab = 'index'] = useSegments() as string[];
  const isInTabs = group === '(tabs)';

  const [index, setIndex] = useState(0);
  const step = TOUR_STEPS[index];
  const isThere = isInTabs && tab === step.tab;
  const isLast = index === TOUR_STEPS.length - 1;

  const area = useRef<View>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [found, setFound] = useState<{ index: number; tab: TourTab; spot: Spot | null } | null>(null);
  const openTab = useRef<TourTab | null>(null);

  useEffect(() => {
    if (isInTabs && !isThere) router.navigate(TOUR_TABS[step.tab].href);
  }, [isInTabs, isThere, step.tab, router]);

  useEffect(() => {
    if (!isThere) {
      openTab.current = null;
      return;
    }
    let isCurrent = true;
    const look = async () => {
      const spot = step.target && area.current ? await findTarget(step.target, area.current) : null;
      if (!isCurrent) return;
      openTab.current = step.tab;
      setFound((shown) => (shown?.index === index && isSameSpot(shown.spot, spot) ? shown : { index, tab: step.tab, spot }));
    };
    const first = setTimeout(look, openTab.current === step.tab ? 0 : TAB_OPENS_MS);
    const again = setInterval(look, LOOK_AGAIN_MS);
    return () => {
      isCurrent = false;
      clearTimeout(first);
      clearInterval(again);
    };
  }, [isThere, index, step]);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isInTabs) return false;
      setIndex((shown) => Math.max(0, shown - 1));
      return true;
    });
    return () => back.remove();
  }, [isInTabs]);

  const isCardShown = isThere && found?.index === index;
  useEffect(() => {
    if (isCardShown) AccessibilityInfo.announceForAccessibility(`${step.title}. ${step.text}`);
  }, [isCardShown, step]);

  // Something else opened over the tabs, like a tapped notification. The tour waits underneath.
  if (!isInTabs) return null;

  // The light stays on the last button until the next one is found, but not when that one is on another tab.
  const spot = isThere && found?.tab === step.tab && found.spot ? withPadding(found.spot) : null;

  return (
    <View
      ref={area}
      collapsable={false}
      style={styles.area}
      onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}
      accessibilityViewIsModal>
      {size.width > 0 && <TourSpotlight width={size.width} height={size.height} spot={spot} />}

      {isCardShown && size.height > 0 && (
        <View style={[styles.cardArea, cardPlace(spot, size.height, insets)]} pointerEvents="box-none">
          <Animated.View key={index} entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)} style={styles.card}>
            <View style={styles.titleRow}>
              <View style={styles.icon}>
                <IconSymbol name={step.icon} size={18} color={AuroraColors.text} />
              </View>
              <View style={styles.titles}>
                <ThemedText type="caption" variant="secondary" maxFontSizeMultiplier={1.6}>
                  {TOUR_TABS[step.tab].name} · {index + 1} of {TOUR_STEPS.length}
                </ThemedText>
                <ThemedText type="h3" accessibilityRole="header" maxFontSizeMultiplier={1.6}>{step.title}</ThemedText>
              </View>
              {!isLast && (
                <Pressable onPress={onEnd} hitSlop={8} style={styles.skip} accessibilityRole="button" accessibilityLabel="Skip the tour">
                  <ThemedText type="bodyBold" variant="secondary" maxFontSizeMultiplier={1.4}>Skip</ThemedText>
                </Pressable>
              )}
            </View>
            <ScrollView style={styles.text} alwaysBounceVertical={false}>
              <ThemedText type="body">{step.text}</ThemedText>
            </ScrollView>
            <View style={styles.buttons}>
              {index > 0 && <Button label="Back" variant="secondary" onPress={() => setIndex(index - 1)} />}
              <Button label={isLast ? 'Done' : 'Next'} onPress={isLast ? onEnd : () => setIndex(index + 1)} style={styles.next} />
            </View>
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  area: StyleSheet.absoluteFillObject,
  cardArea: { position: 'absolute', left: Spacing.md, right: Spacing.md, alignItems: 'center' },
  card: {
    ...Shadows.floating,
    flexShrink: 1,
    width: '100%',
    maxWidth: 440,
    gap: Spacing.sm + 2,
    padding: Spacing.md - 4,
    borderRadius: BorderRadius.large + 4,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.chrome,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.primarySoft,
  },
  titles: { flex: 1 },
  skip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.xs },
  text: { flexGrow: 0, flexShrink: 1 },
  buttons: { flexDirection: 'row', gap: Spacing.sm },
  next: { flex: 1 },
});
