import { memo, useEffect, useMemo, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { describeRun } from '@/components/feed/run-map-page';
import { RouteThumb } from '@/components/run/route-thumb';
import { AuroraColors } from '@/constants/theme';
import { getMapPicture } from '@/services/mapPictures';
import type { RunCard } from '@/services/supabase';

interface RunPictureProps {
  card: Pick<RunCard, 'route' | 'center' | 'tiles'>;
  trailColor?: string | null;
  height: number;
  /** Points at the top and bottom that something else covers. */
  coveredTop?: number;
  coveredBottom?: number;
}

/** A picture of the streets under a run, with its tiles and trail. As wide as its place. */
export const RunPicture = memo(function RunPicture({ card, trailColor, height, coveredTop, coveredBottom }: RunPictureProps) {
  const [width, setWidth] = useState(0);
  /** Undefined while it's being drawn, null when that didn't work. */
  const [uri, setUri] = useState<string | null>();
  const drawing = useMemo(
    () => describeRun(card, trailColor, coveredTop, coveredBottom),
    [card, trailColor, coveredTop, coveredBottom],
  );

  useEffect(() => {
    if (width === 0) return;
    let isCurrent = true;
    getMapPicture(drawing, width, height).then((picture) => {
      if (isCurrent) setUri(picture);
    });
    return () => {
      isCurrent = false;
    };
  }, [drawing, width, height]);

  return (
    <View style={[styles.place, { height }]} onLayout={({ nativeEvent }) => setWidth(Math.round(nativeEvent.layout.width))}>
      {uri ? (
        // React Native's own Image: expo-image stays empty when the card is captured for sharing.
        <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : uri === null && card.route ? (
        <RouteThumb route={card.route} color={trailColor} size={Math.min(height - (coveredTop ?? 0) - (coveredBottom ?? 0), 180)} />
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  place: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: AuroraColors.mapGround },
});
