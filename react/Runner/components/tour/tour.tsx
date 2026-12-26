import { useEffect, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSegments } from 'expo-router';

import { TourGuide } from '@/components/tour/tour-guide';
import { TourIntro } from '@/components/tour/tour-intro';
import { watchSignedInUser } from '@/services/supabase';
import { checkTourFor, endTour, getTourPhase, showTourSteps, subscribeToTour } from '@/services/tour';

/**
 * The tour for new runners (services/tour.ts), over the whole app. A plain view
 * and not a popup: iOS doesn't open a popup while the sign-in screen is closing.
 */
export function Tour() {
  const phase = useSyncExternalStore(subscribeToTour, getTourPhase, getTourPhase);
  const isInTabs = (useSegments() as string[])[0] === '(tabs)';

  useEffect(() => watchSignedInUser((userId) => void checkTourFor(userId)), []);

  if (phase === 'intro' && isInTabs) {
    return (
      <View style={styles.layer}>
        <TourIntro onDone={showTourSteps} onSkip={endTour} />
      </View>
    );
  }
  if (phase === 'steps') {
    return (
      <View style={styles.layer} pointerEvents="box-none">
        <TourGuide onEnd={endTour} />
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  // Above the banners for coins and attacks.
  layer: { ...StyleSheet.absoluteFillObject, zIndex: 1000, elevation: 20 },
});
