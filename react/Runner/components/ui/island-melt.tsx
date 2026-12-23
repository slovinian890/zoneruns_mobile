import { useCallback, useState, type ReactNode } from 'react';
import { PixelRatio, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Canvas, Fill, Shader, Skia } from '@shopify/react-native-skia';
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useFocusEffect } from 'expo-router';

import { useIslandTarget, type IslandTarget } from '@/hooks/use-island-target';
import * as Haptics from '@/services/haptics';

/** An element that melts into the island. x and y are its centre on screen before any scrolling. */
export interface MeltDrop {
  x: number;
  y: number;
  width: number;
  height: number;
  /** True when the content fills a circle. Anything else shrinks first and turns into a drop on the way up. */
  round: boolean;
  /** Pass a function to hear when it's fully inside the island, so an animated picture can stop drawing. */
  content: ReactNode | ((visible: boolean) => ReactNode);
  /** Sits on top of the drop and disappears as soon as it starts to melt (e.g. an edit badge). */
  badge?: ReactNode;
  /** 0–1, how pressed the touch target underneath is. Leave it out for content that answers a press itself. */
  pressed?: SharedValue<number>;
}

interface IslandMeltProps {
  scrollY: SharedValue<number>;
  /** The one nearer the top of the page, so it goes in first. */
  first: MeltDrop;
  second?: MeltDrop | null;
}

type DropShape = Pick<MeltDrop, 'x' | 'y' | 'width' | 'height' | 'round'>;

interface DropState {
  x: number;
  y: number;
  /** Size of the content, 1 = as laid out. */
  scale: number;
  /** Radius of the content as it is now. */
  reach: number;
  /** Radius of the liquid around it. Round content is its own drop; anything else gets one that forms on the way. */
  radius: number;
  progress: number;
}

/** The island grabs a drop this far before it would have arrived on its own — that's the "magnet". */
const GRAB_DISTANCE = 46;
/**
 * How much scrolling one melt takes. An element further down rides up with the page until it's this far from the end.
 * On Profile the photo arrives 138 after the hero, so with less than that they go in one after the other.
 */
const MELT_RANGE = 130;
/** Share of its melt after which a drop leaves its place on the page and heads for the island. */
const LIFT_OFF = 0.4;
/** Extra room for content that isn't a circle, so its corners stay inside its drop. */
const LOOSE_FIT = 1.15;
/** A drop's size as it goes in; small enough to be fully hidden inside the island. */
const SWALLOWED_RADIUS = 13;
/** Longest gap, in points, the liquid can bridge (roughly half of this). */
const MAX_STICKINESS = 84;
/** One physical pixel in points, for a crisp liquid edge. Read here because worklets can't call PixelRatio. */
const PIXEL = 1 / PixelRatio.get();
const NO_DROP: DropState = { x: -1000, y: -1000, scale: 0, reach: 0.01, radius: 0.01, progress: 0 };

/**
 * The liquid: the island and both drops as distance fields joined with a smooth
 * minimum, which is what makes them stretch towards each other and fuse.
 */
const LIQUID = `
uniform float2 islandCenter;
uniform float2 islandHalf;
uniform float3 dropA;
uniform float3 dropB;
uniform float2 reach;
uniform float2 ink;
uniform float2 goo;
uniform float visible;
uniform float pixel;

float pill(float2 p, float2 halfSize) {
  float r = min(halfSize.x, halfSize.y);
  float2 q = abs(p) - halfSize + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}

float fuse(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float liquid(float2 p) {
  float island = pill(p - islandCenter, islandHalf);
  float a = length(p - dropA.xy) - dropA.z;
  float b = length(p - dropB.xy) - dropB.z;
  // Only the island's underside gives way; its top edge is the real cutout and never moves.
  float below = smoothstep(-islandHalf.y, 2.6 * islandHalf.y, p.y - islandCenter.y);
  float d = fuse(fuse(island, a, max(1.0, goo.x * below)), b, max(1.0, goo.y * below));
  return (1.0 - smoothstep(-pixel, pixel, d)) * visible;
}`;

/** Behind the photo and hero: the liquid itself. */
const liquidBehind = Skia.RuntimeEffect.Make(`${LIQUID}
half4 main(float2 p) {
  return half4(0.0, 0.0, 0.0, liquid(p));
}`);

/** In front of them: ink running down over each one as it goes in. */
const inkInFront = Skia.RuntimeEffect.Make(`${LIQUID}
float within(float2 p, float3 drop, float size) {
  return 1.0 - smoothstep(0.5, 1.5, length(p - drop.xy) - size);
}

float flooded(float2 p, float3 drop, float size, float amount) {
  float down = (p.y - drop.y + size) / (2.0 * size);
  return 1.0 - smoothstep(amount * 1.6 - 0.5, amount * 1.6, down);
}

half4 main(float2 p) {
  float overA = within(p, dropA, reach.x) * flooded(p, dropA, reach.x, ink.x);
  float over = mix(overA, flooded(p, dropB, reach.y, ink.y), within(p, dropB, reach.y));
  return half4(0.0, 0.0, 0.0, liquid(p) * over);
}`);

function smoothstep(from: number, to: number, value: number): number {
  'worklet';
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

function mix(from: number, to: number, amount: number): number {
  'worklet';
  return from + (to - from) * amount;
}

/** How far the liquid reaches for a drop: strongest halfway in, gone once the island is whole again. */
function stickiness(progress: number): number {
  'worklet';
  return mix(1, MAX_STICKINESS, smoothstep(0.2, 0.6, progress) * (1 - smoothstep(0.7, 1, progress)));
}

/** Follows the finger at first, then gets pulled in faster and faster until it's inside the island. */
function dropAt(rest: DropShape, island: IslandTarget, scroll: number, range: MeltRange): DropState {
  'worklet';
  const progress = Math.min(1, Math.max(0, (scroll - range.start) / (range.end - range.start)));
  const pull = smoothstep(LIFT_OFF, 1, progress);
  const halfSize = Math.max(rest.width, rest.height) / 2;
  const scale = mix(1, SWALLOWED_RADIUS / halfSize, Math.pow(progress, rest.round ? 1.15 : 0.8));
  const reach = halfSize * scale * (rest.round ? 1 : LOOSE_FIT);
  // No liquid before its own melt starts: it would show through a photo that isn't solid.
  const formed = rest.round ? smoothstep(0.02, 0.12, progress) : smoothstep(0.3, 0.6, progress);
  return {
    // Rises first and swings over later, so it never slides across the name next to it.
    x: mix(rest.x, island.centerX, pull * pull),
    y: mix(rest.y - scroll, island.centerY, pull),
    scale,
    reach,
    radius: formed * (rest.round ? reach - 1 : reach),
    progress,
  };
}

/** Just the numbers — the content is React elements, which can't be sent to the UI thread. */
function shapeOf({ x, y, width, height, round }: MeltDrop): DropShape {
  return { x, y, width, height, round };
}

/** Longer than the tab transition (200ms). */
const CANVAS_DELAY = 350;

/**
 * True once the screen has settled. Building the canvases takes long enough to
 * stall a tab switch, and Android rebuilds them every time the tab reappears.
 */
function useSettledOnScreen(): boolean {
  const [settled, setSettled] = useState(false);
  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => setSettled(true), CANVAS_DELAY);
      return () => {
        clearTimeout(timer);
        setSettled(false);
      };
    }, []),
  );
  return settled;
}

function gulpHaptic() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
}

/** Scroll positions between which one element melts. */
export interface MeltRange {
  start: number;
  /** From here the element is off its place on the page, so its touch target has to go too. */
  liftOff: number;
  end: number;
}

/** When an element melts. `restY` is its centre on screen before any scrolling. */
export function meltRange(restY: number, island: IslandTarget): MeltRange {
  const end = Math.max(80, restY - Math.max(0, island.centerY) - GRAB_DISTANCE);
  const start = Math.max(0, end - MELT_RANGE);
  return { start, liftOff: mix(start, end, LIFT_OFF), end };
}

/**
 * Overlay that carries one or two elements up the screen and melts them
 * into the Dynamic Island as the page scrolls. It ignores touches: the page
 * keeps the real, tappable areas underneath and leaves their pictures to this.
 */
export function IslandMelt({ scrollY, first, second }: IslandMeltProps) {
  const { width } = useWindowDimensions();
  const island = useIslandTarget();
  const reducedMotion = useReducedMotion();
  const gulp = useSharedValue(0);
  const settled = useSettledOnScreen();
  const showLiquid = settled && !reducedMotion;

  const firstRest = shapeOf(first);
  const firstRange = meltRange(first.y, island);
  const secondRest = second ? shapeOf(second) : null;
  const secondRange = meltRange(second?.y ?? 0, island);

  const dropA = useDerivedValue(() => dropAt(firstRest, island, scrollY.get(), firstRange));
  const dropB = useDerivedValue(() =>
    secondRest ? dropAt(secondRest, island, scrollY.get(), secondRange) : NO_DROP,
  );

  const swallowed = useDerivedValue(
    () => (dropA.get().progress >= 1 ? 1 : 0) + (dropB.get().progress >= 1 ? 1 : 0),
  );
  const dropCount = second ? 2 : 1;

  useAnimatedReaction(
    () => swallowed.get(),
    (count, previous) => {
      if (reducedMotion || previous === null || count <= previous) return;
      gulp.set(withSequence(withTiming(1, { duration: 90 }), withSpring(0, { duration: 450, dampingRatio: 0.45 })));
      if (count === dropCount) scheduleOnRN(gulpHaptic);
    },
  );

  const uniforms = useDerivedValue(() => {
    const a = dropA.get();
    const b = dropB.get();
    const swell = gulp.get();
    return {
      islandCenter: [island.centerX, island.centerY + swell * 2],
      islandHalf: [island.halfWidth + swell * 9, island.halfHeight + swell * 4],
      dropA: [a.x, a.y, Math.max(0.01, a.radius)],
      dropB: [b.x, b.y, Math.max(0.01, b.radius)],
      reach: [a.reach, b.reach],
      ink: [smoothstep(0.5, 0.95, a.progress), smoothstep(0.5, 0.95, b.progress)],
      goo: [stickiness(a.progress), stickiness(b.progress)],
      visible: smoothstep(0.02, 0.12, Math.max(a.progress, b.progress)),
      pixel: PIXEL,
    };
  });

  // Down to where the lower drop is on screen once it starts to melt; before that there's no liquid around it.
  const secondBottom = second ? second.y + second.height / 2 - secondRange.start : 0;
  const canvasHeight = Math.max(first.y + first.height / 2, secondBottom) + 24;
  const canvasStyle = [styles.canvas, { width, height: canvasHeight }];
  const edge = island.centerY + island.halfHeight;

  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {liquidBehind && showLiquid && (
        <Canvas style={canvasStyle}>
          <Fill>
            <Shader source={liquidBehind} uniforms={uniforms} />
          </Fill>
        </Canvas>
      )}
      <DropView drop={first} state={dropA} scrollY={scrollY} edge={edge} reducedMotion={reducedMotion} />
      {second && <DropView drop={second} state={dropB} scrollY={scrollY} edge={edge} reducedMotion={reducedMotion} />}
      {inkInFront && showLiquid && (
        <Canvas style={canvasStyle}>
          <Fill>
            <Shader source={inkInFront} uniforms={uniforms} />
          </Fill>
        </Canvas>
      )}
    </View>
  );
}

interface DropViewProps {
  drop: MeltDrop;
  state: SharedValue<DropState>;
  scrollY: SharedValue<number>;
  /** The underside of the island. */
  edge: number;
  reducedMotion: boolean;
}

function DropView({ drop, state, scrollY, edge, reducedMotion }: DropViewProps) {
  const { x, y, width, height, content, pressed } = drop;
  const [visible, setVisible] = useState(true);

  useAnimatedReaction(
    () => state.get().progress < 1,
    (isVisible, wasVisible) => {
      if (isVisible !== (wasVisible ?? true)) scheduleOnRN(setVisible, isVisible);
    },
  );

  const dropStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      // No flight and no liquid: scroll with the page and fade out on the way under the island.
      const scroll = scrollY.get();
      const belowEdge = y - height / 2 - scroll - edge;
      return {
        opacity: smoothstep(-height * 0.4, height * 0.1, belowEdge),
        transform: [{ translateX: 0 }, { translateY: -scroll }, { scale: 1 }],
      };
    }
    const now = state.get();
    return {
      // The ink is behind it too, so fading is what dissolves it.
      opacity: 1 - smoothstep(0.62, 0.95, now.progress),
      transform: [
        { translateX: now.x - x },
        { translateY: now.y - y },
        { scale: now.scale * (1 - 0.04 * (pressed?.get() ?? 0)) },
      ],
    };
  });

  const badgeStyle = useAnimatedStyle(() => {
    const shown = reducedMotion ? 1 : 1 - smoothstep(0, 0.25, state.get().progress);
    return { opacity: shown, transform: [{ scale: mix(0.4, 1, shown) }] };
  });

  return (
    <Animated.View style={[styles.drop, { left: x - width / 2, top: y - height / 2, width, height }, dropStyle]}>
      {typeof content === 'function' ? content(visible) : content}
      {drop.badge && <Animated.View style={[StyleSheet.absoluteFill, badgeStyle]}>{drop.badge}</Animated.View>}
    </Animated.View>
  );
}

/** Press state for a drop's touch target, eased so a quick tap still reads as a press. */
export function useDropPress() {
  const pressed = useSharedValue(0);
  return {
    pressed,
    onPressIn: () => pressed.set(withTiming(1, { duration: 120 })),
    onPressOut: () => pressed.set(withTiming(0, { duration: 120 })),
  };
}

const styles = StyleSheet.create({
  canvas: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  drop: {
    position: 'absolute',
  },
});
