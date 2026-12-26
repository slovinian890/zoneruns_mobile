import { useEffect, useState } from 'react';
import { BackHandler, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import * as Location from 'expo-location';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { TourPicture, type TourPictureName } from '@/components/tour/tour-picture';
import { Button } from '@/components/ui/button';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, Spacing } from '@/constants/theme';
import { TILE_DAYS } from '@/services/tileClocks';

interface IntroPage {
  picture: TourPictureName;
  title: string;
  text: string;
}

const PAGES: IntroPage[] = [
  {
    picture: 'take',
    title: 'Run to take your city',
    text: 'The map is made of tiles. After a run, switch on Competitive and the tiles you ran through are yours. Close a loop and you take everything inside it too.',
  },
  {
    picture: 'keep',
    title: 'Then keep what’s yours',
    text: `Rivals can run over your tiles and take them. Tiles nobody visits for ${TILE_DAYS.free} days start to fade, so go back for them.`,
  },
];

const LOCATION_PAGE: IntroPage = {
  picture: 'location',
  title: 'Find the tiles around you',
  text: 'Your location draws your route, measures your distance and shows the tiles nearby. Your phone asks for it next.',
};

/** What the game is about, and why the phone is about to ask for the location. */
export function TourIntro({ onDone, onSkip }: { onDone: () => void; onSkip: () => void }) {
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  // Large text needs the room more than the picture does.
  const pictureHeight = height * (fontScale > 1.3 ? 0.22 : 0.4);
  const [index, setIndex] = useState(0);
  /** Not when it was already allowed or refused: then the phone won't ask. */
  const [asksLocation, setAsksLocation] = useState(false);

  useEffect(() => {
    Location.getForegroundPermissionsAsync()
      .then(({ status }) => setAsksLocation(status === Location.PermissionStatus.UNDETERMINED))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setIndex((shown) => Math.max(0, shown - 1));
      return true;
    });
    return () => back.remove();
  }, []);

  const pages = asksLocation ? [...PAGES, LOCATION_PAGE] : PAGES;
  const page = pages[index];
  const isLast = index === pages.length - 1;

  return (
    <View
      style={[styles.screen, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + Spacing.md }]}
      accessibilityViewIsModal>
      <View style={styles.top}>
        {/* The phone's question comes next either way, so there is nothing to skip on its page. */}
        {page !== LOCATION_PAGE && (
          <Pressable onPress={onSkip} hitSlop={12} style={styles.skip} accessibilityRole="button" accessibilityLabel="Skip the tour">
            <ThemedText type="bodyBold" variant="secondary">Skip</ThemedText>
          </Pressable>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.page} showsVerticalScrollIndicator={false}>
        <Animated.View key={page.picture} style={styles.pageContent} entering={FadeIn.duration(250).reduceMotion(ReduceMotion.System)}>
          <TourPicture name={page.picture} size={Math.min(width - Spacing.xl * 2, pictureHeight, 340)} />
          <ThemedText type="h1" style={styles.centered} accessibilityRole="header">{page.title}</ThemedText>
          <ThemedText type="body" variant="secondary" style={styles.centered}>{page.text}</ThemedText>
        </Animated.View>
      </ScrollView>

      <View style={styles.dots} accessible accessibilityLabel={`Page ${index + 1} of ${pages.length}`}>
        {pages.map(({ picture }, dot) => (
          <View key={picture} style={[styles.dot, dot === index && styles.dotOn]} />
        ))}
      </View>
      <Button label={isLast ? (page === LOCATION_PAGE ? 'Continue' : 'Show me around') : 'Next'} onPress={isLast ? onDone : () => setIndex(index + 1)} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: Spacing.md, backgroundColor: AuroraColors.bg },
  top: { minHeight: 44, alignItems: 'flex-end', justifyContent: 'center' },
  skip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.sm },
  page: { flexGrow: 1, justifyContent: 'center', paddingVertical: Spacing.md },
  pageContent: { alignItems: 'center', gap: Spacing.md },
  centered: { textAlign: 'center', maxWidth: 420 },
  dots: { flexDirection: 'row', alignSelf: 'center', gap: Spacing.sm - 2, marginVertical: Spacing.md },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: AuroraColors.chromeRaised },
  dotOn: { backgroundColor: AuroraColors.primary },
});
