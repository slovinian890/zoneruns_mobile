import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { AppState, PixelRatio, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import {
  Canvas,
  Circle,
  Group,
  Image,
  ImageShader,
  LinearGradient,
  RadialGradient,
  Rect,
  Skia,
  useImage,
  vec,
  type SkImage,
} from '@shopify/react-native-skia';
import { Easing, useDerivedValue, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';

import { AuroraColors } from '@/constants/theme';
import { useAppSettings } from '@/hooks/use-app-settings';

// The actual reference photo — a chromatic light-streak — recoloured for a
// dark UI not by editing the file, but by sitting it under a dark scrim Rect
// in the canvas below. This is the one layer meant to be recognisable as
// "a photo", not an abstract gradient. Cropped to the middle a phone shows.
const ambientStreakSource = require('../assets/images/ambient-streak.jpg');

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

/**
 * The background moves a few points a second, so 15 steps a second already look
 * smooth. Every step makes the phone redraw the whole screen, including all the
 * glass blurs above it, so moving at the display's full 60–120 costs the app
 * its smooth scrolling without anyone seeing a difference.
 */
const STEP_MS = 1000 / 15;

/** Seconds for each layer to travel one way across its path. */
const TRAVEL = { drift: 18, sweep: 9, photo: 26 };
// While a screen loads, the sweep and the photo speed up so the background reads as "working".
const TRAVEL_LOADING = { drift: 18, sweep: 3.2, photo: 8 };

// Glide back to the resting position when "Moving background" is switched off
// in Settings. With the system's reduced motion on, withTiming jumps there.
const SETTLE = { duration: 600, easing: Easing.out(Easing.cubic) };

/**
 * How long the background stands still after a touch. Scrolling needs the whole
 * phone, and nobody looks at the background meanwhile. Long enough for a flick
 * to run out: a scroll takes the touch away from here, so its end isn't seen.
 */
const REST_AFTER_TOUCH_MS = 3000;
let lastTouchAt = 0;
const noteTouch = () => {
  lastTouchAt = Date.now();
};

/** How many one-way trips each layer has made so far. */
type Trips = typeof TRAVEL;

/** 0 → 1 → 0 → …, easing at both ends. */
function thereAndBack(trips: number): number {
  'worklet';
  return (1 - Math.cos(Math.PI * trips)) / 2;
}

function useAppIsActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state !== 'background'));
    return () => subscription.remove();
  }, []);
  return active;
}

/** Moves the background along in STEP_MS steps. Stops completely when nothing should move. */
function useTrips(moving: boolean, loading: boolean): SharedValue<Trips> {
  const trips = useSharedValue<Trips>({ drift: 0, sweep: 0, photo: 0 });
  const latest = useRef<Trips>({ drift: 0, sweep: 0, photo: 0 });

  useEffect(() => {
    if (!moving) return;
    const travel = loading ? TRAVEL_LOADING : TRAVEL;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      // Capped, so a busy moment pauses the background instead of making it jump.
      const seconds = Math.min(now - last, STEP_MS * 2) / 1000;
      last = now;
      if (now - lastTouchAt < REST_AFTER_TOUCH_MS) return;
      const { drift, sweep, photo } = latest.current;
      latest.current = {
        drift: drift + seconds / travel.drift,
        sweep: sweep + seconds / travel.sweep,
        photo: photo + seconds / travel.photo,
      };
      trips.set(latest.current);
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [moving, loading, trips]);

  return trips;
}

const GRAIN_TILE = 128;

/** The grain, worked out once and then repeated. Calculating noise for the whole screen on every redraw was the most expensive part of it. */
function makeGrain(density: number): SkImage | null {
  const size = Math.round(GRAIN_TILE * density);
  const surface = Skia.Surface.Make(size, size);
  if (!surface) return null;
  const paint = Skia.Paint();
  paint.setShader(Skia.Shader.MakeFractalNoise(2.4, 2.4, 3, 7, GRAIN_TILE, GRAIN_TILE));
  const canvas = surface.getCanvas();
  canvas.scale(density, density);
  canvas.drawRect(Skia.XYWHRect(0, 0, GRAIN_TILE, GRAIN_TILE), paint);
  return surface.makeImageSnapshot();
}

interface GlowProps {
  /** Resting position and how far it travels, in points. */
  x: number;
  y: number;
  travelX: number;
  travelY: number;
  radius: number;
  colors: string[];
  opacity: SharedValue<number>;
  trips: SharedValue<Trips>;
  layer: 'drift' | 'sweep';
  /** 1 while moving, 0 at rest. */
  motion: SharedValue<number>;
}

function Glow({ x, y, travelX, travelY, radius, colors, opacity, trips, layer, motion }: GlowProps) {
  const transform = useDerivedValue(() => {
    const trip = trips.get()[layer];
    return [
      { translateX: x + travelX * thereAndBack(trip) * motion.get() },
      // A little slower than sideways, so the path never repeats exactly.
      { translateY: y - travelY * thereAndBack(trip / 1.17) * motion.get() },
    ];
  });

  return (
    <Group transform={transform}>
      <Circle cx={0} cy={0} r={radius} opacity={opacity}>
        <RadialGradient c={vec(0, 0)} r={radius} colors={colors} />
      </Circle>
    </Group>
  );
}

interface AmbientBackgroundProps {
  variant: AmbientVariant;
}

function AmbientBackground({ variant }: AmbientBackgroundProps) {
  const { width, height } = useWindowDimensions();
  const { movingBackground } = useAppSettings();
  const systemReducedMotion = useReducedMotion();
  const appIsActive = useAppIsActive();
  const canMove = movingBackground && !systemReducedMotion;

  const photo = useImage(ambientStreakSource);
  const [grain] = useState(() => makeGrain(PixelRatio.get()));
  const trips = useTrips(canMove && appIsActive, variant === 'loading');

  const motion = useSharedValue(canMove ? 1 : 0);
  useEffect(() => {
    motion.set(withTiming(canMove ? 1 : 0, SETTLE));
  }, [canMove, motion]);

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

  // The photo's slow Ken Burns drift: a gentle zoom plus a slight pan, each on
  // its own rhythm so the motion never feels mechanical.
  const photoTransform = useDerivedValue(() => {
    const trip = trips.get().photo;
    return [
      { translateX: width * 0.05 * thereAndBack(trip / 1.3) * motion.get() },
      { translateY: -height * 0.04 * thereAndBack(trip / 1.6) * motion.get() },
      { scale: 1 + 0.14 * thereAndBack(trip) * motion.get() },
    ];
  });

  // These pull spectrum hues directly (Mint/Dusk/Peach), not `primary` — this
  // canvas is one of the few places the iridescent palette is meant to show up,
  // kept independent from the neutral white/black UI chrome.
  const chartreuse = useMemo(() => [rgba(AuroraColors.zoneMine, 1), rgba(AuroraColors.zoneMine, 0)], []);
  const forest = useMemo(() => [rgba(AuroraColors.accentForest, 1), rgba(AuroraColors.accentForest, 0)], []);
  const amber = useMemo(() => [rgba(AuroraColors.accentAmber, 1), rgba(AuroraColors.accentAmber, 0)], []);
  // Near-white core fading through a hint of mint at the edge — a glossy
  // highlight rather than a colour wash, so it reads as premium sheen.
  const sweepColors = useMemo(() => [rgba(AuroraColors.primary, 0.9), rgba(AuroraColors.zoneMine, 0.35), rgba(AuroraColors.zoneMine, 0)], []);

  if (width === 0 || height === 0) return null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Canvas style={StyleSheet.absoluteFill}>
        <Group transform={photoTransform} origin={vec(width / 2, height / 2)}>
          <Image image={photo} x={-width * 0.15} y={-height * 0.15} width={width * 1.3} height={height * 1.3} fit="cover" />
        </Group>

        {/* Scrim — recolours the bright reference photo for this dark UI; drops while loading so the photo itself visibly brightens. */}
        <Rect x={0} y={0} width={width} height={height} color={AuroraColors.bg} opacity={scrimOpacity} />

        <Glow x={width * 0.1} y={height * -0.05} travelX={width * 0.04} travelY={height * 0.04} radius={width * 0.75} colors={chartreuse} opacity={chartreuseOpacity} trips={trips} layer="drift" motion={motion} />
        <Glow x={width * 1.05} y={height * 0.55} travelX={width * 0.03} travelY={height * 0.03} radius={width * 0.7} colors={forest} opacity={forestOpacity} trips={trips} layer="drift" motion={motion} />
        <Glow x={width * 0.4} y={height * 1.05} travelX={width * 0.03} travelY={height * 0.03} radius={width * 0.8} colors={amber} opacity={amberOpacity} trips={trips} layer="drift" motion={motion} />
        {/* Sweep — the one glow that visibly travels, not just breathes; brightens and quickens while a screen loads. */}
        <Glow x={width * 0.15} y={height * 0.3} travelX={width * 0.55} travelY={height * 0.3} radius={width * 0.55} colors={sweepColors} opacity={sweepOpacity} trips={trips} layer="sweep" motion={motion} />

        {/* Grain — keeps the glows from banding, so they read as a textured wash instead of a smooth airbrush blur. */}
        {grain && (
          <Rect x={0} y={0} width={width} height={height} opacity={0.07}>
            <ImageShader image={grain} tx="repeat" ty="repeat" fit="none" transform={[{ scale: 1 / PixelRatio.get() }]} />
          </Rect>
        )}

        {/* Vignette — keeps the floating tab bar area calm regardless of variant. */}
        <Rect x={0} y={height * 0.72} width={width} height={height * 0.28}>
          <LinearGradient
            start={vec(0, height * 0.72)}
            end={vec(0, height)}
            colors={['transparent', rgba(AuroraColors.bg, 0.65)]}
          />
        </Rect>
      </Canvas>
    </View>
  );
}

const styles = StyleSheet.create({ app: { flex: 1 } });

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
      <View style={styles.app} onTouchStart={noteTouch} onTouchMove={noteTouch} onTouchEnd={noteTouch}>
        {children}
      </View>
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
