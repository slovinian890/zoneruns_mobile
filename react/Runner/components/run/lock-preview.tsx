import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, View } from 'react-native';

import { LockCard } from '@/components/run/lock-card';
import { tileLookOf } from '@/constants/hex-skins';
import { useCardMap, useSampleRun } from '@/hooks/use-sample-run';
import type { LockScreenLook } from '@/services/appSettings';
import type { ProfileCard } from '@/services/profileCardService';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

/** As high as the preview of the other tabs, so the tabs don't move. */
const HEIGHT = 190;

interface LockPreviewProps {
  card: ProfileCard;
  look: LockScreenLook;
}

/** The runner's latest run on a lock screen. */
export function LockPreview({ card, look }: LockPreviewProps) {
  const tileLook = tileLookOf(card.hex_skin, card.trail_color ?? DEFAULT_TRAIL_COLOR);
  const sample = useSampleRun(true);
  const map = useCardMap(sample, tileLook.color);
  return (
    <LinearGradient
      colors={['#58708F', '#3A4256', '#6B545E']}
      start={{ x: 1, y: 0 }}
      end={{ x: 0, y: 1 }}
      style={styles.wall}
      accessible
      accessibilityRole="image"
      accessibilityLabel={look === 'map' ? 'Your run on the lock screen, with a map' : 'Your run on the lock screen, with the trail to your start'}>
      <View>{sample && <LockCard look={look} sample={sample} map={map} tileLook={tileLook} />}</View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  wall: { height: HEIGHT, justifyContent: 'center', paddingHorizontal: 8, borderRadius: 20, overflow: 'hidden' },
});
