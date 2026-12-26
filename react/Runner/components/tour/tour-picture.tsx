import { useEffect } from 'react';
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, G, Path } from 'react-native-svg';

import { AuroraColors } from '@/constants/theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedG = Animated.createAnimatedComponent(G);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export type TourPictureName = 'take' | 'keep' | 'location';

type Tile = [q: number, r: number];

const SIZE = 300;
/** The map of tiles is a little wider than SIZE. */
const EDGE = 15;
const TILE_RADIUS = 21;
const MAP_RINGS = 4;
const LOOP_RING = 2;
const DRAW_MS = 1500;

const ringOf = ([q, r]: Tile) => Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
const centerOf = ([q, r]: Tile) => ({
  x: SIZE / 2 + TILE_RADIUS * Math.sqrt(3) * (q + r / 2),
  y: SIZE / 2 + TILE_RADIUS * 1.5 * r,
});

function outline(tiles: Tile[]): string {
  return tiles
    .map((tile) => {
      const { x, y } = centerOf(tile);
      const corners = [0, 1, 2, 3, 4, 5].map((corner) => {
        const angle = (Math.PI / 180) * (60 * corner - 90);
        const radius = TILE_RADIUS - 1.5;
        return `${(x + radius * Math.cos(angle)).toFixed(1)} ${(y + radius * Math.sin(angle)).toFixed(1)}`;
      });
      return `M${corners.join('L')}Z`;
    })
    .join('');
}

const ALL_TILES: Tile[] = [];
for (let q = -MAP_RINGS; q <= MAP_RINGS; q++) {
  for (let r = -MAP_RINGS; r <= MAP_RINGS; r++) {
    if (ringOf([q, r]) <= MAP_RINGS) ALL_TILES.push([q, r]);
  }
}

/** The six corners of the ring the runner goes around. */
const LOOP_CORNERS: Tile[] = [
  [0, -LOOP_RING],
  [LOOP_RING, -LOOP_RING],
  [LOOP_RING, 0],
  [0, LOOP_RING],
  [-LOOP_RING, LOOP_RING],
  [-LOOP_RING, 0],
];
const LOOP_PATH = `M${LOOP_CORNERS.map((tile) => `${centerOf(tile).x} ${centerOf(tile).y}`).join('L')}Z`;
const LOOP_LENGTH = 6 * LOOP_RING * TILE_RADIUS * Math.sqrt(3);

const RIVAL_TILES: Tile[] = [[2, -2], [2, -1], [1, -1], [2, 0], [1, 0]];
const isRival = ([q, r]: Tile) => RIVAL_TILES.some(([rivalQ, rivalR]) => rivalQ === q && rivalR === r);

const MAP = outline(ALL_TILES);
const LOOP_LAND = outline(ALL_TILES.filter((tile) => ringOf(tile) <= LOOP_RING));
const KEPT_LAND = outline(ALL_TILES.filter((tile) => ringOf(tile) <= LOOP_RING && !isRival(tile)));
const LOST_LAND = outline(RIVAL_TILES);

/** A little map of tiles: a loop that takes them, a rival who takes some back, or the runner's own place. */
export function TourPicture({ name, size }: { name: TourPictureName; size: number }) {
  const isStill = useReducedMotion();
  const drawn = useSharedValue(isStill ? 1 : 0);
  const taken = useSharedValue(isStill ? 1 : 0);
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (isStill) return;
    if (name === 'location') {
      pulse.set(withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1));
      return;
    }
    if (name === 'take') drawn.set(withTiming(1, { duration: DRAW_MS, easing: Easing.inOut(Easing.quad) }));
    taken.set(withDelay(name === 'take' ? DRAW_MS : 500, withTiming(1, { duration: 450 })));
  }, [name, isStill, drawn, taken, pulse]);

  const routeProps = useAnimatedProps(() => ({ strokeDashoffset: LOOP_LENGTH * (1 - drawn.get()) }));
  const takenProps = useAnimatedProps(() => ({ opacity: taken.get() }));
  const pulseProps = useAnimatedProps(() => ({ r: 12 + 40 * pulse.get(), opacity: 0.45 * (1 - pulse.get()) }));

  return (
    <Svg width={size} height={size} viewBox={`${-EDGE} ${-EDGE} ${SIZE + EDGE * 2} ${SIZE + EDGE * 2}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={MAP} fill={AuroraColors.surface} />
      {name === 'take' && (
        <>
          <AnimatedG animatedProps={takenProps}>
            <Path d={LOOP_LAND} fill={AuroraColors.zoneMine} fillOpacity={0.6} />
          </AnimatedG>
          <AnimatedPath
            d={LOOP_PATH}
            fill="none"
            stroke={AuroraColors.primary}
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={[LOOP_LENGTH, LOOP_LENGTH]}
            animatedProps={routeProps}
          />
          <Circle cx={centerOf(LOOP_CORNERS[0]).x} cy={centerOf(LOOP_CORNERS[0]).y} r={8} fill={AuroraColors.primary} />
        </>
      )}
      {name === 'keep' && (
        <>
          <Path d={KEPT_LAND} fill={AuroraColors.zoneMine} fillOpacity={0.6} />
          <Path d={LOST_LAND} fill={AuroraColors.zoneMine} fillOpacity={0.6} />
          <AnimatedG animatedProps={takenProps}>
            <Path d={LOST_LAND} fill={AuroraColors.zoneRival} />
          </AnimatedG>
        </>
      )}
      {name === 'location' && (
        <>
          <AnimatedCircle cx={SIZE / 2} cy={SIZE / 2} fill={AuroraColors.zoneMine} animatedProps={pulseProps} />
          <Circle cx={SIZE / 2} cy={SIZE / 2} r={12} fill={AuroraColors.zoneMine} stroke={AuroraColors.primary} strokeWidth={4} />
        </>
      )}
    </Svg>
  );
}
