import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Image } from 'expo-image';
import {
  Canvas,
  Rect,
  Circle,
  RadialGradient,
  LinearGradient,
  FractalNoise,
  vec,
} from '@shopify/react-native-skia';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { AuroraColors } from '@/constants/theme';
import { useAppSettings } from '@/hooks/use-app-settings';

const AnimatedImage = Animated.createAnimatedComponent(Image);
// The actual reference photo — a chromatic light-streak — recoloured for a
// dark UI not by editing the file, but by sitting it under a dark scrim Rect
// in the canvas below. This is the one layer meant to be recognisable as
// "a photo", not an abstract gradient.
const ambientStreakSource = require('../assets/images/ambient-streak.png');

export type AmbientVariant = 'default' | 'focus' | 'active' | 'loading';

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// Target glow opacity per variant — the drift/positions stay identical, only
// how strong each glow reads changes, so switching screens never jumps.
// Dusk (forest) stays the dominant wash, same as the reference's indigo
// blur; Mint (chartreuse) and Peach (amber) are secondary touches, not a
// brand color — no single hue should read as "the app's color". `sweep` is
// the extra drifting highlight below — it's the one glow that's meant to
// visibly travel rather than just breathe in place, so screens that want
// more or less of that "moving light" feel tune it independently.
// `scrim` is how much of the dark base sits over the photo — lower means
// more of the actual image shows through. Loading drops it noticeably so the
// photo itself visibly brightens and comes forward, instead of only a glow
// changing underneath unchanged content.
const VARIANT_TARGETS: Record<AmbientVariant, { chartreuse: number; forest: number; amber: number; sweep: number; scrim: number }> = {
  default: { chartreuse: 0.14, forest: 0.42, amber: 0.16, sweep: 0.1, scrim: 0.87 },
  // Data-heavy screens (Runs, run detail): one dim glow behind the header, calm everywhere else.
  focus: { chartreuse: 0.06, forest: 0, amber: 0.08, sweep: 0.05, scrim: 0.92 },
  // Live recording screen: the glow runs hotter.
  active: { chartreuse: 0.2, forest: 0.42, amber: 0.16, sweep: 0.16, scrim: 0.83 },
  // A screen's initial data fetch: the photo brightens, the sweep quickens,
  // and the Ken Burns drift on the photo itself speeds up — the background
  // reads as "working", instead of a static screen behind a lone "Loading..." label.
  loading: { chartreuse: 0.22, forest: 0.4, amber: 0.2, sweep: 0.3, scrim: 0.56 },
};

const DRIFT_DURATION = 18000;
const DRIFT_EASE = Easing.inOut(Easing.sin);

// Glide back to the resting position when "Moving background" is switched off
// in Settings. With the system's reduced motion on, withTiming jumps there.
const SETTLE = { duration: 600, easing: Easing.out(Easing.cubic) };

// The sweep glow's own travel speed — independent of its opacity above, and
// much quicker than the calm glows' drift so it reads as a deliberate light
// sweeping through, not just atmosphere. Swaps to SWEEP_DURATION_LOADING
// while a screen's data is fetching, for the livelier "working" feel.
const SWEEP_DURATION_CALM = 9000;
const SWEEP_DURATION_LOADING = 3200;

// The photo's own slow Ken Burns drift — this is the main "infinite
// movement": a continuous, never-settling zoom + pan on the actual
// reference image, not just the abstract glows above it.
const IMAGE_DURATION_CALM = 26000;
const IMAGE_DURATION_LOADING = 8000;

/** One glow's base position, in fractions of screen width/height, and drift amplitude in the same units. */
function useDrift(baseXFrac: number, baseYFrac: number, ampFrac: number, width: number, height: number, reducedMotion: boolean) {
  const x = useSharedValue(baseXFrac * width);
  const y = useSharedValue(baseYFrac * height);

  useEffect(() => {
    const bx = baseXFrac * width;
    const by = baseYFrac * height;
    if (reducedMotion) {
      x.set(withTiming(bx, SETTLE));
      y.set(withTiming(by, SETTLE));
      return;
    }
    x.set(withRepeat(withTiming(bx + ampFrac * width, { duration: DRIFT_DURATION, easing: DRIFT_EASE }), -1, true));
    y.set(withRepeat(withTiming(by - ampFrac * height, { duration: DRIFT_DURATION * 1.15, easing: DRIFT_EASE }), -1, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height, reducedMotion]);

  return { x, y };
}

/**
 * Same idea as useDrift, but for the one glow that's meant to visibly travel
 * across the screen — wider amplitude, and a `fast` flag that swaps to a
 * quicker loop (restarting it) while a screen is loading.
 */
function useSweep(baseXFrac: number, baseYFrac: number, ampXFrac: number, ampYFrac: number, width: number, height: number, reducedMotion: boolean, fast: boolean) {
  const x = useSharedValue(baseXFrac * width);
  const y = useSharedValue(baseYFrac * height);

  useEffect(() => {
    const bx = baseXFrac * width;
    const by = baseYFrac * height;
    if (reducedMotion) {
      x.set(withTiming(bx, SETTLE));
      y.set(withTiming(by, SETTLE));
      return;
    }
    const duration = fast ? SWEEP_DURATION_LOADING : SWEEP_DURATION_CALM;
    x.set(withRepeat(withTiming(bx + ampXFrac * width, { duration, easing: DRIFT_EASE }), -1, true));
    y.set(withRepeat(withTiming(by - ampYFrac * height, { duration: duration * 1.2, easing: DRIFT_EASE }), -1, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height, reducedMotion, fast]);

  return { x, y };
}

/**
 * Slow, continuous Ken Burns drift for the photo layer: a gentle zoom plus a
 * slight pan, each on its own loop so the motion never feels mechanical.
 * Quickens while `fast` (loading) without changing the amplitude, so it
 * reads as the same photo working a little harder, not a different effect.
 */
function useImageMotion(width: number, height: number, reducedMotion: boolean, fast: boolean) {
  const scale = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);

  useEffect(() => {
    if (reducedMotion || width === 0 || height === 0) {
      scale.set(withTiming(1, SETTLE));
      tx.set(withTiming(0, SETTLE));
      ty.set(withTiming(0, SETTLE));
      return;
    }
    const duration = fast ? IMAGE_DURATION_LOADING : IMAGE_DURATION_CALM;
    scale.set(withRepeat(withTiming(1.14, { duration, easing: DRIFT_EASE }), -1, true));
    tx.set(withRepeat(withTiming(width * 0.05, { duration: duration * 1.3, easing: DRIFT_EASE }), -1, true));
    ty.set(withRepeat(withTiming(-height * 0.04, { duration: duration * 1.6, easing: DRIFT_EASE }), -1, true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height, reducedMotion, fast]);

  return { scale, tx, ty };
}

interface AmbientBackgroundProps {
  variant: AmbientVariant;
}

function AmbientBackground({ variant }: AmbientBackgroundProps) {
  const { width, height } = useWindowDimensions();
  const { movingBackground } = useAppSettings();
  const systemReducedMotion = useReducedMotion();
  const reducedMotion = systemReducedMotion || !movingBackground;

  const r1 = width * 0.75;
  const r2 = width * 0.7;
  const r3 = width * 0.8;

  const glow1 = useDrift(0.1, -0.05, 0.04, width, height, reducedMotion);
  const glow2 = useDrift(1.05, 0.55, 0.03, width, height, reducedMotion);
  const glow3 = useDrift(0.4, 1.05, 0.03, width, height, reducedMotion);
  // Travels a much wider path than the calm glows above — this is the one
  // piece of "infinite movement" meant to read as deliberate motion rather
  // than ambient breathing, echoing the drifting light-streak reference.
  const sweep = useSweep(0.15, 0.3, 0.55, 0.3, width, height, reducedMotion, variant === 'loading');
  const sweepRadius = width * 0.55;
  const image = useImageMotion(width, height, reducedMotion, variant === 'loading');

  const chartreuseOpacity = useSharedValue(VARIANT_TARGETS.default.chartreuse);
  const forestOpacity = useSharedValue(VARIANT_TARGETS.default.forest);
  const amberOpacity = useSharedValue(VARIANT_TARGETS.default.amber);
  const sweepOpacity = useSharedValue(VARIANT_TARGETS.default.sweep);
  const scrimOpacity = useSharedValue(VARIANT_TARGETS.default.scrim);

  useEffect(() => {
    const target = VARIANT_TARGETS[variant];
    chartreuseOpacity.set(withTiming(target.chartreuse, { duration: 600 }));
    forestOpacity.set(withTiming(target.forest, { duration: 600 }));
    amberOpacity.set(withTiming(target.amber, { duration: 600 }));
    sweepOpacity.set(withTiming(target.sweep, { duration: 600 }));
    scrimOpacity.set(withTiming(target.scrim, { duration: 600 }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [variant]);

  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: image.tx.value }, { translateY: image.ty.value }, { scale: image.scale.value }],
  }));

  // Static colour stops — opacity itself is animated via the gradient's own
  // start-stop alpha, so these are plain strings recomputed only when the
  // underlying brand colours would change (never, in practice). These pull
  // spectrum hues directly (Mint/Dusk/Peach), not `primary` — this canvas is
  // one of the few places the iridescent palette is meant to show up, kept
  // independent from the neutral white/black UI chrome.
  const chartreuse = useMemo(() => [rgba(AuroraColors.zoneMine, 1), rgba(AuroraColors.zoneMine, 0)], []);
  const forest = useMemo(() => [rgba(AuroraColors.accentForest, 1), rgba(AuroraColors.accentForest, 0)], []);
  const amber = useMemo(() => [rgba(AuroraColors.accentAmber, 1), rgba(AuroraColors.accentAmber, 0)], []);
  // Near-white core fading through a hint of mint at the edge — a glossy
  // highlight rather than a colour wash, so it reads as premium sheen.
  const sweepColors = useMemo(() => [rgba(AuroraColors.primary, 0.9), rgba(AuroraColors.zoneMine, 0.35), rgba(AuroraColors.zoneMine, 0)], []);

  if (width === 0 || height === 0) return null;

  return (
    <Animated.View style={StyleSheet.absoluteFill} pointerEvents="none">
      <AnimatedImage
        source={ambientStreakSource}
        contentFit="cover"
        style={[
          { position: 'absolute', top: -height * 0.15, left: -width * 0.15, width: width * 1.3, height: height * 1.3 },
          imageStyle,
        ]}
      />

      <Canvas style={StyleSheet.absoluteFill}>
        {/* Scrim — recolours the bright reference photo for this dark UI; drops while loading so the photo itself visibly brightens. */}
        <Rect x={0} y={0} width={width} height={height} color={AuroraColors.bg} opacity={scrimOpacity} />

        <Circle cx={glow1.x} cy={glow1.y} r={r1} opacity={chartreuseOpacity}>
          <RadialGradient c={vec(width * 0.1, height * -0.05)} r={r1} colors={chartreuse} />
        </Circle>

        <Circle cx={glow2.x} cy={glow2.y} r={r2} opacity={forestOpacity}>
          <RadialGradient c={vec(width * 1.05, height * 0.55)} r={r2} colors={forest} />
        </Circle>

        <Circle cx={glow3.x} cy={glow3.y} r={r3} opacity={amberOpacity}>
          <RadialGradient c={vec(width * 0.4, height * 1.05)} r={r3} colors={amber} />
        </Circle>

        {/* Sweep — the one glow that visibly travels, not just breathes; brightens and quickens while a screen loads. */}
        <Circle cx={sweep.x} cy={sweep.y} r={sweepRadius} opacity={sweepOpacity}>
          <RadialGradient c={vec(width * 0.15, height * 0.3)} r={sweepRadius} colors={sweepColors} />
        </Circle>

        {/* Grain — higher frequency than plain anti-banding dither so the glow reads as a textured dot-matrix wash, closer to a halftone sheen than a smooth airbrush blur. Lighter now that the photo underneath carries its own grain. */}
        <Rect x={0} y={0} width={width} height={height} opacity={0.07}>
          <FractalNoise freqX={2.4} freqY={2.4} octaves={3} seed={7} tileWidth={width} tileHeight={height} />
        </Rect>

        {/* Vignette — keeps the floating tab bar area calm regardless of variant. */}
        <Rect x={0} y={height * 0.72} width={width} height={height * 0.28}>
          <LinearGradient
            start={vec(0, height * 0.72)}
            end={vec(0, height)}
            colors={['transparent', rgba(AuroraColors.bg, 0.65)]}
          />
        </Rect>
      </Canvas>
    </Animated.View>
  );
}

interface AmbientContextValue {
  setVariant: (variant: AmbientVariant) => void;
}

const AmbientContext = createContext<AmbientContextValue | null>(null);

/** Mount once at the app root — one Canvas for the whole app, never per-screen. */
export function AmbientBackgroundProvider({ children }: PropsWithChildren) {
  const [variant, setVariant] = useState<AmbientVariant>('default');
  const value = useMemo(() => ({ setVariant }), []);

  return (
    <AmbientContext.Provider value={value}>
      <AmbientBackground variant={variant} />
      {children}
    </AmbientContext.Provider>
  );
}

/**
 * Call once per screen: sets the shared ambient background's mood whenever
 * this screen gains focus, and again if `variant` itself changes while this
 * screen is already focused (e.g. Run's background going 'active' the
 * instant recording starts, not just on next navigation focus) — `variant`
 * is a useCallback dep specifically so useFocusEffect re-fires on that
 * change too, not only on focus/blur.
 */
export function useAmbientVariant(variant: AmbientVariant) {
  const ctx = useContext(AmbientContext);

  useFocusEffect(
    useCallback(() => {
      ctx?.setVariant(variant);
    }, [ctx, variant]),
  );
}
