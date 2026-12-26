import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

import type { Spot } from '@/components/tour/tour-targets';
import { AuroraColors } from '@/constants/theme';

const AnimatedPath = Animated.createAnimatedComponent(Path);

const MAX_CORNER = 26;
const MOVE = { duration: 280, easing: Easing.bezier(0.23, 1, 0.32, 1) };

function roundedBox({ x, y, width, height }: Spot): string {
  'worklet';
  const r = Math.min(width / 2, height / 2, MAX_CORNER);
  const arc = `A${r} ${r} 0 0 1 `;
  return (
    `M${x + r} ${y}H${x + width - r}${arc}${x + width} ${y + r}V${y + height - r}${arc}${x + width - r} ${y + height}` +
    `H${x + r}${arc}${x} ${y + height - r}V${y + r}${arc}${x + r} ${y}Z`
  );
}

const closed = ({ x, y, width, height }: Spot): Spot => ({ x: x + width / 2, y: y + height / 2, width: 0, height: 0 });

interface TourSpotlightProps {
  width: number;
  height: number;
  /** The bright place. Null darkens everything. */
  spot: Spot | null;
}

/** Darkens the screen except for one place, and slides that place to the next button. */
export function TourSpotlight({ width, height, spot }: TourSpotlightProps) {
  const isStill = useReducedMotion();
  const hole = useSharedValue<Spot>({ x: width / 2, y: height / 2, width: 0, height: 0 });
  const last = useRef<Spot | null>(null);

  useEffect(() => {
    const from = last.current;
    last.current = spot;
    if (!spot && !from) return;
    // It opens where the button is, instead of flying in from somewhere.
    if (spot && !from) hole.set(closed(spot));
    const next = spot ?? closed(from!);
    hole.set(isStill ? next : withTiming(next, MOVE));
  }, [spot, hole, isStill]);

  const shadeProps = useAnimatedProps(() => ({ d: `M0 0H${width}V${height}H0Z${roundedBox(hole.get())}` }));
  const edgeProps = useAnimatedProps(() => ({ d: roundedBox(hole.get()), strokeOpacity: hole.get().width > 1 ? 1 : 0 }));

  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <AnimatedPath animatedProps={shadeProps} fill="#000000" fillOpacity={0.76} fillRule="evenodd" />
      <AnimatedPath animatedProps={edgeProps} fill="none" stroke={AuroraColors.zoneMine} strokeWidth={2} />
    </Svg>
  );
}
