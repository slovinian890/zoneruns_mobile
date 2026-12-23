import { useImperativeHandle, useMemo, type Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  Canvas,
  Circle,
  FilterMode,
  Group,
  ImageShader,
  LinearGradient,
  MipmapMode,
  Oval,
  Path,
  RadialGradient,
  Rect,
  Shader,
  Skia,
  usePathValue,
  vec,
  type SkPath,
} from '@shopify/react-native-skia';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useDerivedValue } from 'react-native-reanimated';

import { drawParticles, type ParticleScene } from '@/components/heroes/hero-particles';
import { heroShader } from '@/components/heroes/hero-shader';
import { SPIN_SECONDS, useHeroMotion, type HeroMotionState } from '@/components/heroes/use-hero-motion';
import { useHeroSprite, type LoadedHero } from '@/components/heroes/use-hero-sprite';
import { getHeroTraits, type HeroTraits } from '@/constants/hero-traits';
import { HERO_TIER_COUNT } from '@/constants/hero-sprites';
import { AuroraColors } from '@/constants/theme';

export interface HeroStageHandle {
  /** Starts the power-up, e.g. while a level-up is on its way to the server. */
  charge: () => void;
  /** Ends a power-up without the blast, e.g. when that level-up failed. */
  calm: () => void;
  enter: () => void;
  leave: () => void;
  setPressed: (isPressed: boolean) => void;
}

interface HeroStageProps {
  slug: string;
  tier: number;
  width: number;
  height: number;
  /** Colour of the podium's rim. */
  rarityColor: string;
  /** Shown as a dark silhouette. */
  locked?: boolean;
  /** Can be tapped, thrown around and held to power up. Needs a GestureHandlerRootView above it. */
  interactive?: boolean;
  /** Draws a floor of hexes around the podium. */
  showFloor?: boolean;
  /** Room around the stage that's drawn on too, for a jump that goes higher and a landing ring that's wider. */
  bleed?: { top: number; sides: number };
  /** Pass false while the screen is hidden. */
  active?: boolean;
  ref?: Ref<HeroStageHandle>;
}

const NO_BLEED = { top: 0, sides: 0 };

/** How flat the ground looks: a circle on it is this much shorter than it is wide. */
const PERSPECTIVE = 0.34;
const RAYS_FROM_TIER = 10;
const RAY_COUNT = 12;
const RING_SECONDS = 0.6;
const NEAREST = { filter: FilterMode.Nearest, mipmap: MipmapMode.None };

const withAlpha = (hex: string, alpha: number) =>
  hex + Math.round(Math.min(Math.max(alpha, 0), 1) * 255).toString(16).padStart(2, '0');

const toUnitRgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function addGroundHex(path: SkPath, cx: number, cy: number, radius: number) {
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 3) * i;
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius * PERSPECTIVE;
    if (i === 0) path.moveTo(px, py);
    else path.lineTo(px, py);
  }
  path.close();
}

/** Where everything stands, worked out once per stage size. */
function layOutStage(width: number, height: number) {
  const radius = Math.min(width * 0.31, height * 0.36);
  const thickness = radius * 0.17;
  const centerX = width / 2;
  const groundY = height - radius * PERSPECTIVE - thickness - height * 0.035;
  return { radius, thickness, centerX, groundY };
}

type StageLayout = ReturnType<typeof layOutStage>;

/** Dots per art pixel: heroes grow with their tier, and tiny ones aren't blown up into giants. */
function heroScale(hero: LoadedHero, width: number, height: number, groundY: number) {
  const grown = 0.64 + 0.36 * ((hero.tier - 1) / (HERO_TIER_COUNT - 1));
  const headroom = groundY - height * 0.05;
  return Math.min((headroom * grown) / hero.height, (width * 1.04) / hero.width, height / 62);
}

interface LayerProps {
  layout: StageLayout;
  motion: HeroMotionState;
  traits: HeroTraits;
}

function Backlight({ layout, motion, traits, tier, height, dimmed }: LayerProps & { tier: number; height: number; dimmed: boolean }) {
  const { time, charge, flash, reducedMotion } = motion;
  const { centerX, groundY } = layout;
  const middleY = groundY - height * 0.34;
  // Never past the canvas edge, where it would be cut off in a straight line.
  const glowRadius = Math.min(height * 0.56, centerX, middleY);
  const strength = dimmed ? 0.16 : 0.34 + 0.16 * (tier / HERO_TIER_COUNT);
  const restingRays = dimmed || tier < RAYS_FROM_TIER ? 0 : 0.16 + 0.2 * ((tier - RAYS_FROM_TIER) / (HERO_TIER_COUNT - RAYS_FROM_TIER));

  const rays = useMemo(() => {
    const path = Skia.Path.Make();
    const half = (Math.PI / RAY_COUNT) * 0.42;
    for (let i = 0; i < RAY_COUNT; i++) {
      const angle = (i / RAY_COUNT) * Math.PI * 2;
      path.moveTo(0, 0);
      path.lineTo(Math.cos(angle - half) * height, Math.sin(angle - half) * height);
      path.lineTo(Math.cos(angle + half) * height, Math.sin(angle + half) * height);
      path.close();
    }
    return path;
  }, [height]);

  const glowOpacity = useDerivedValue(() => {
    const pulse = reducedMotion ? 0 : Math.sin(time.get() * 1.7) * 0.12;
    return Math.min(1, strength * (1 + pulse) + charge.get() * 0.4 + flash.get() * 0.3);
  });
  const rayOpacity = useDerivedValue(() => Math.min(1, Math.max(restingRays, charge.get() * 0.5) + flash.get() * 0.25));
  const rayTransform = useDerivedValue(() => [
    { translateX: centerX },
    { translateY: middleY },
    { rotate: reducedMotion ? 0 : time.get() * 0.16 },
  ]);

  return (
    <>
      <Circle cx={centerX} cy={middleY} r={glowRadius} opacity={glowOpacity}>
        <RadialGradient
          c={vec(centerX, middleY)}
          r={glowRadius}
          colors={[traits.accent, withAlpha(traits.accent, 0.45), withAlpha(traits.accent, 0)]}
          positions={[0, 0.42, 1]}
        />
      </Circle>
      <Group transform={rayTransform} opacity={rayOpacity}>
        <Path path={rays}>
          <RadialGradient
            c={vec(0, 0)}
            r={glowRadius * 1.05}
            colors={[withAlpha(traits.spark, 0.9), withAlpha(traits.accent, 0.5), withAlpha(traits.accent, 0)]}
            positions={[0, 0.4, 1]}
          />
        </Path>
      </Group>
    </>
  );
}

/** A slab cut from the territory map: the hex this hero stands on. */
function Podium({ layout, motion, traits, rarityColor, showFloor }: LayerProps & { rarityColor: string; showFloor: boolean }) {
  const { radius, thickness, centerX, groundY } = layout;
  const { y, time, charge, flash, ringStart, ringPower, unit } = motion;

  const { top, side, rim, inner, floor } = useMemo(() => {
    const topPath = Skia.Path.Make();
    addGroundHex(topPath, centerX, groundY, radius);
    const innerPath = Skia.Path.Make();
    addGroundHex(innerPath, centerX, groundY, radius * 0.8);

    const corner = (degrees: number) => {
      const angle = (degrees * Math.PI) / 180;
      return vec(centerX + Math.cos(angle) * radius, groundY + Math.sin(angle) * radius * PERSPECTIVE);
    };
    const front = [corner(180), corner(120), corner(60), corner(0)];
    const sidePath = Skia.Path.Make();
    const rimPath = Skia.Path.Make();
    front.forEach((point, i) => {
      if (i === 0) {
        sidePath.moveTo(point.x, point.y);
        rimPath.moveTo(point.x, point.y);
      } else {
        sidePath.lineTo(point.x, point.y);
        rimPath.lineTo(point.x, point.y);
      }
    });
    [...front].reverse().forEach((point) => sidePath.lineTo(point.x, point.y + thickness));
    sidePath.close();

    const floorPath = Skia.Path.Make();
    const pitch = Math.sqrt(3) * radius * 1.06;
    for (let column = -2; column <= 2; column++) {
      for (let row = -2; row <= 2; row++) {
        if (column === 0 && row === 0) continue;
        const offsetX = column * pitch * (Math.sqrt(3) / 2);
        const offsetY = (row + Math.abs(column % 2) / 2) * pitch * PERSPECTIVE;
        addGroundHex(floorPath, centerX + offsetX, groundY + thickness + offsetY, radius);
      }
    }
    return { top: topPath, side: sidePath, rim: rimPath, inner: innerPath, floor: floorPath };
  }, [centerX, groundY, radius, thickness]);

  const innerOpacity = useDerivedValue(() => Math.min(1, 0.35 + charge.get() * 0.65 + flash.get() * 0.5));
  // The shadow is how you read height: it shrinks and fades as the hero rises.
  const lift = useDerivedValue(() => Math.min(1, Math.max(0, -y.get()) / (190 * unit)));
  const shadowTransform = useDerivedValue(() => [
    { translateX: centerX + motion.x.get() },
    { translateY: groundY },
    { scaleX: 1 - lift.get() * 0.5 },
    { scaleY: (1 - lift.get() * 0.5) * PERSPECTIVE },
  ]);
  const shadowOpacity = useDerivedValue(() => 0.62 * (1 - lift.get() * 0.75));

  const ringLife = useDerivedValue(() => Math.min(1, (time.get() - ringStart.get()) / RING_SECONDS));
  const ringTransform = useDerivedValue(() => {
    const spread = 0.35 + (1 - Math.pow(1 - ringLife.get(), 3)) * (0.5 + ringPower.get());
    return [{ translateX: centerX }, { translateY: groundY }, { scaleX: spread }, { scaleY: spread * PERSPECTIVE }];
  });
  const ringOpacity = useDerivedValue(() => (1 - ringLife.get()) * Math.min(1, ringPower.get() + 0.2));

  return (
    <>
      {showFloor && (
        <Path path={floor} style="stroke" strokeWidth={1}>
          <RadialGradient
            c={vec(centerX, groundY + thickness)}
            r={radius * 3}
            origin={vec(centerX, groundY + thickness)}
            transform={[{ scaleY: 0.5 }]}
            colors={[withAlpha(AuroraColors.primary, 0.42), withAlpha(AuroraColors.primary, 0)]}
          />
        </Path>
      )}
      <Path path={side}>
        <LinearGradient
          start={vec(0, groundY)}
          end={vec(0, groundY + radius * PERSPECTIVE + thickness)}
          colors={[AuroraColors.surfaceSolid, AuroraColors.mapBase]}
        />
      </Path>
      <Path path={top} color={AuroraColors.surfaceSolid} />
      <Path path={top}>
        <RadialGradient
          c={vec(centerX, groundY)}
          r={radius}
          origin={vec(centerX, groundY)}
          transform={[{ scaleY: PERSPECTIVE }]}
          colors={[withAlpha(traits.accent, 0.55), withAlpha(traits.accent, 0.08)]}
        />
      </Path>
      <Path path={inner} style="stroke" strokeWidth={1.5} color={traits.accent} opacity={innerOpacity} />
      <Path path={top} style="stroke" strokeWidth={1} color={withAlpha(rarityColor, 0.5)} />
      <Path path={rim} style="stroke" strokeWidth={2.5} strokeJoin="round" strokeCap="round" color={rarityColor} />

      <Group transform={shadowTransform} opacity={shadowOpacity}>
        <Circle cx={0} cy={0} r={radius * 0.5}>
          <RadialGradient c={vec(0, 0)} r={radius * 0.5} colors={['#000000', '#000000CC', '#00000000']} positions={[0, 0.6, 1]} />
        </Circle>
      </Group>
      <Group transform={ringTransform} opacity={ringOpacity}>
        <Oval x={-radius} y={-radius} width={radius * 2} height={radius * 2} style="stroke" strokeWidth={radius * 0.09} color={traits.spark} />
      </Group>
    </>
  );
}

function HeroBody({ layout, motion, traits, hero, scale, locked }: LayerProps & { hero: LoadedHero; scale: number; locked: boolean }) {
  const { centerX, groundY } = layout;
  const { time, x, y, tilt, squash, held, charge, flash, spinStart, reducedMotion, unit } = motion;
  const { motion: style } = traits;
  const accent = useMemo(() => toUnitRgb(traits.accent), [traits.accent]);

  const transform = useDerivedValue(() => {
    const now = time.get();
    const moving = reducedMotion ? 0 : 1;
    const hover = style.hovers ? (-9 + Math.sin(now * 1.7) * 5) * unit * moving : 0;
    const tremble = Math.sin(now * 74) * charge.get() * 2.6 * unit * moving;
    const spin = Math.min(1, (now - spinStart.get()) / SPIN_SECONDS);
    const turn = spin < 1 ? Math.cos((1 - Math.pow(1 - spin, 2)) * Math.PI * 2) : 1;
    return [
      { translateX: centerX + x.get() + tremble },
      { translateY: groundY + y.get() + hover },
      { rotate: tilt.get() },
      { scaleX: scale * (1 + squash.get() * 0.85) * turn },
      { scaleY: scale * (1 - squash.get()) },
      { translateX: -hero.centerX },
      { translateY: -hero.height },
    ];
  });

  const uniforms = useDerivedValue(() => {
    const alive = reducedMotion || locked ? 0 : 1;
    // Carried through the air, it flaps for its life.
    const effort = held.get() || y.get() < -30 * unit ? 1.6 : 1;
    const px = hero.height * alive;
    return {
      size: [hero.width, hero.height],
      centerX: hero.centerX,
      core: style.core * hero.height,
      time: time.get(),
      breathe: Math.max(alive, style.breathe * px),
      flap: style.flap * px * effort,
      flapSpeed: style.flapSpeed,
      fold: style.fold * alive,
      sway: style.sway * px,
      wobble: style.wobble * px,
      outline: locked ? 0.7 : Math.min(1, charge.get() + flash.get()),
      flash: Math.min(1, flash.get() + charge.get() * 0.25),
      locked: locked ? 1 : 0,
      accent,
    };
  });

  if (!heroShader) return null;
  // Room around the sprite for wing beats and the outline.
  const margin = 12;
  return (
    <Group transform={transform}>
      <Rect x={-margin} y={-margin} width={hero.width + margin * 2} height={hero.height + margin * 2}>
        <Shader source={heroShader} uniforms={uniforms}>
          <ImageShader
            image={hero.image}
            x={0}
            y={0}
            width={hero.width}
            height={hero.height}
            fit="fill"
            tx="decal"
            ty="decal"
            sampling={NEAREST}
          />
        </Shader>
      </Rect>
    </Group>
  );
}

function useParticleLayer(front: boolean, { layout, motion, traits }: LayerProps, count: number, bodyHeight: number, height: number) {
  const { time, x, y, charge, burstStart, burstPower, reducedMotion, unit } = motion;
  const { centerX, groundY, radius } = layout;
  const style = traits.particles;

  return usePathValue((path) => {
    'worklet';
    if (reducedMotion) return;
    const scene: ParticleScene = {
      style,
      time: time.get(),
      count,
      pixel: Math.max(1.4, 2.7 * unit),
      centerX,
      heroX: centerX + x.get(),
      heroY: groundY + y.get() - bodyHeight * 0.5,
      groundY,
      spread: radius * 1.35,
      rise: height * 0.8,
      charge: charge.get(),
      burstAge: time.get() - burstStart.get(),
      burstPower: burstPower.get(),
    };
    drawParticles(path, scene, front);
  });
}

/**
 * A living hero on its hex. It breathes, flaps and glows on its own; when
 * `interactive` it can also be poked (tap), picked up and thrown (drag),
 * squashed and launched (drag down) and powered up (hold).
 */
export function HeroStage({
  slug, tier, width, height, rarityColor, locked = false, interactive = false, showFloor = false, bleed = NO_BLEED, active = true, ref,
}: HeroStageProps) {
  const traits = getHeroTraits(slug);
  const motion = useHeroMotion({ height, headroom: bleed.top, active, bounce: traits.motion.bounce, idleHops: !locked });
  const { commands } = motion;
  const hero = useHeroSprite(slug, tier, (isSameHero) => (isSameHero ? commands.transform() : commands.enter()));

  const layout = useMemo(() => layOutStage(width, height), [width, height]);
  const scale = hero ? heroScale(hero, width, height, layout.groundY) : 1;
  const bodyHeight = hero ? hero.height * scale : height * 0.5;

  useImperativeHandle(ref, () => ({
    charge: commands.charge,
    calm: commands.calm,
    enter: commands.enter,
    leave: commands.leave,
    setPressed: commands.setPressed,
  }), [commands]);

  const layer = { layout, motion, traits };
  const particleCount = locked ? 0 : Math.round(7 + tier * 0.9);
  const particlesBehind = useParticleLayer(false, layer, particleCount, bodyHeight, height);
  const particlesInFront = useParticleLayer(true, layer, particleCount, bodyHeight, height);

  const gesture = useMemo(() => {
    const tap = Gesture.Tap()
      .maxDuration(280)
      .onBegin(() => commands.setPressed(true))
      .onEnd(() => commands.poke())
      .onFinalize(() => commands.setPressed(false));
    const carry = Gesture.Pan()
      .minDistance(8)
      .onStart(() => commands.grab())
      .onUpdate((event) => commands.drag(event.translationX, event.translationY, width))
      .onFinalize((event) => commands.drop(event.velocityX, event.velocityY));
    const power = Gesture.LongPress()
      .minDuration(280)
      .maxDistance(24)
      .shouldCancelWhenOutside(false)
      .onStart(() => commands.startCharge())
      .onFinalize(() => commands.release(true));
    return Gesture.Race(carry, power, tap);
  }, [commands, width]);

  const canvas = (
    <Canvas style={[styles.canvas, { top: -bleed.top, left: -bleed.sides, right: -bleed.sides }]} pointerEvents="none">
      <Group transform={[{ translateX: bleed.sides }, { translateY: bleed.top }]}>
        <Backlight {...layer} tier={tier} height={height} dimmed={locked} />
        <Podium {...layer} rarityColor={rarityColor} showFloor={showFloor} />
        <Path path={particlesBehind} color={traits.accent} />
        {hero && <HeroBody {...layer} hero={hero} scale={scale} locked={locked} />}
        <Path path={particlesInFront} color={traits.spark} />
      </Group>
    </Canvas>
  );

  if (!interactive) return <View style={{ width, height }}>{canvas}</View>;
  return (
    <GestureDetector gesture={gesture}>
      <View style={{ width, height }} collapsable={false}>{canvas}</View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  canvas: {
    position: 'absolute',
    bottom: 0,
  },
});
