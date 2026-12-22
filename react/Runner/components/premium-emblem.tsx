import { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { BlurMask, Canvas, CornerPathEffect, Group, Path, RadialGradient, Skia, SweepGradient, vec } from '@shopify/react-native-skia';
import { Easing, useDerivedValue, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { IconSymbol } from '@/components/ui/icon-symbol';
import { AuroraColors } from '@/constants/theme';

const WIDTH = 280;
const HEIGHT = 132;
const CENTER = vec(WIDTH / 2, HEIGHT / 2);
const TILE_RADIUS = 34;
// Distance between tile centres; the extra 5 is the gap between tiles.
const TILE_PITCH = Math.sqrt(3) * TILE_RADIUS + 5;
const TURN_DURATION = 14000;

// The theme's spectrum, closed into a loop so the sweep has no visible seam.
const SPECTRUM = [
  AuroraColors.primary,
  AuroraColors.zoneMine,
  AuroraColors.primary,
  AuroraColors.accentAmber,
  AuroraColors.danger,
  AuroraColors.primary,
];

function addHex(path: ReturnType<typeof Skia.Path.Make>, cx: number, cy: number, radius: number) {
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 90);
    const x = cx + radius * Math.cos(angle);
    const y = cy + radius * Math.sin(angle);
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  }
  path.close();
}

/**
 * The Premium mark: one claimed hex, lit with the iridescent skin Premium
 * unlocks, sitting in a field of unclaimed ones that fades into the glass.
 */
export function PremiumEmblem() {
  const reducedMotion = useReducedMotion();
  const turn = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion) return;
    turn.set(withRepeat(withTiming(Math.PI * 2, { duration: TURN_DURATION, easing: Easing.linear }), -1, false));
  }, [reducedMotion, turn]);

  const sweepTransform = useDerivedValue(() => [{ rotate: turn.get() }]);

  const { tile, field } = useMemo(() => {
    const tilePath = Skia.Path.Make();
    addHex(tilePath, CENTER.x, CENTER.y, TILE_RADIUS);

    const fieldPath = Skia.Path.Make();
    for (let row = -2; row <= 2; row++) {
      for (let col = -3; col <= 3; col++) {
        if (row === 0 && col === 0) continue;
        const offset = row % 2 === 0 ? 0 : TILE_PITCH / 2;
        addHex(fieldPath, CENTER.x + col * TILE_PITCH + offset, CENTER.y + row * TILE_PITCH * (Math.sqrt(3) / 2), TILE_RADIUS);
      }
    }
    return { tile: tilePath, field: fieldPath };
  }, []);

  return (
    <View style={styles.wrap} accessible={false} importantForAccessibility="no-hide-descendants">
      <Canvas style={StyleSheet.absoluteFill}>
        <Path path={field} style="stroke" strokeWidth={1}>
          <CornerPathEffect r={8} />
          {/* Squashed to the canvas's own proportions, so the field is gone before it reaches any edge. */}
          <RadialGradient
            c={CENTER}
            r={WIDTH / 2}
            origin={CENTER}
            transform={[{ scaleY: HEIGHT / WIDTH }]}
            colors={[AuroraColors.primary + 'B3', AuroraColors.primary + '4D', AuroraColors.primary + '00']}
          />
        </Path>

        <Group opacity={0.5}>
          <Path path={tile}>
            <SweepGradient c={CENTER} colors={SPECTRUM} origin={CENTER} transform={sweepTransform} />
            <BlurMask blur={18} style="normal" />
          </Path>
        </Group>

        <Path path={tile}>
          <CornerPathEffect r={8} />
          <SweepGradient c={CENTER} colors={SPECTRUM} origin={CENTER} transform={sweepTransform} />
        </Path>
      </Canvas>
      <IconSymbol name="crown.fill" size={22} color={AuroraColors.onPrimary} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: WIDTH,
    height: HEIGHT,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
