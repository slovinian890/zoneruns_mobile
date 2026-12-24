import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { AVATAR_FRAMES, FRAME_SCALE } from '@/constants/avatar-frames';

interface AvatarFrameProps {
  slug: string;
  /** Diameter of the photo. The frame reaches past it on every side. */
  size: number;
  /** Lists leave this out: a screen full of moving pictures is tiring. */
  animated?: boolean;
}

/** The decoration around a photo. Goes in the same box as the photo, after it. */
export function AvatarFrame({ slug, size, animated }: AvatarFrameProps) {
  const reducedMotion = useReducedMotion();
  const art = AVATAR_FRAMES[slug];
  // A frame that's newer than this version of the app.
  if (!art) return null;

  const reach = (size * (FRAME_SCALE - 1)) / 2;
  return (
    <View pointerEvents="none" style={[styles.frame, { top: -reach, left: -reach, right: -reach, bottom: -reach }]}>
      <Image source={animated && !reducedMotion ? art.loop : art.still} style={styles.picture} contentFit="fill" accessible={false} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { position: 'absolute' },
  picture: { flex: 1 },
});
