import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Polyline } from 'react-native-svg';

import { IconSymbol } from '@/components/ui/icon-symbol';
import { AuroraColors, BorderRadius } from '@/constants/theme';
import { projectRoute } from '@/services/territoryService';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

/** More points than this can't be told apart at this size. */
const MAX_POINTS = 70;
/** About 15 m. A route smaller than that is GPS noise around someone who stood still. */
const MIN_SPAN_DEG = 0.00014;

const spanOf = (values: number[]) => Math.max(...values) - Math.min(...values);

interface RouteThumbProps {
  /** [lng, lat] points. */
  route: [number, number][] | null | undefined;
  color?: string | null;
  size?: number;
}

/** The shape of a run, small enough to stand in a row. */
export const RouteThumb = memo(function RouteThumb({ route, color, size = 52 }: RouteThumbProps) {
  const points = useMemo(() => {
    if (!route || route.length < 2) return null;
    const step = Math.max(1, Math.ceil(route.length / MAX_POINTS));
    const kept = route.filter((_, i) => i % step === 0 || i === route.length - 1);
    // Degrees of longitude are shorter than degrees of latitude, so without this every route looks too wide.
    const squeeze = Math.cos((route[0][1] * Math.PI) / 180);
    if (Math.max(spanOf(kept.map(([lng]) => lng)), spanOf(kept.map(([, lat]) => lat))) < MIN_SPAN_DEG) return null;
    return projectRoute(kept.map(([lng, lat]) => ({ latitude: lat, longitude: lng * squeeze })), size, size, 8)
      .map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ');
  }, [route, size]);

  return (
    <View style={[styles.box, { width: size, height: size }]}>
      {points ? (
        <Svg width={size} height={size}>
          <Polyline
            points={points}
            fill="none"
            stroke={color || DEFAULT_TRAIL_COLOR}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      ) : (
        <IconSymbol name="figure.run" size={22} color={AuroraColors.textMuted} />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.card,
    backgroundColor: AuroraColors.mapGround,
  },
});
