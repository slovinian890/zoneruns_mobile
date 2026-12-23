import { useMemo } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, { Defs, Ellipse, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { getHeroFrame, getHeroSprite, HERO_TIER_COUNT } from '@/constants/hero-sprites';
import { getHeroTraits } from '@/constants/hero-traits';
import { AuroraColors } from '@/constants/theme';
import { RARITY_COLORS } from '@/services/heroesService';
import type { MyHero } from '@/services/supabase';

/** Something a runner did with a hero that's worth showing off. */
export interface HeroMoment {
  kind: 'unlocked' | 'maxed';
  hero: Pick<MyHero, 'slug' | 'name' | 'rarity'>;
}

/** The feed shows pictures in a frame of this shape, so the card fills it exactly. */
const ASPECT_RATIO = 0.8;
/** How flat the ground looks, same as on the hero stage. */
const PERSPECTIVE = 0.34;
const RAY_COUNT = 12;

const momentTier = (kind: HeroMoment['kind']) => (kind === 'maxed' ? HERO_TIER_COUNT : 1);

function groundHex(cx: number, cy: number, radius: number): string {
  const corners = Array.from({ length: 6 }, (_, i) => {
    const angle = (Math.PI / 3) * i;
    return `${cx + Math.cos(angle) * radius} ${cy + Math.sin(angle) * radius * PERSPECTIVE}`;
  });
  return `M${corners.join('L')}Z`;
}

/** The podium's front face: its three near edges, pulled down by its thickness. */
function podiumSide(cx: number, cy: number, radius: number, thickness: number): string {
  const front = [180, 120, 60, 0].map((degrees) => {
    const angle = (degrees * Math.PI) / 180;
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius * PERSPECTIVE];
  });
  const back = [...front].reverse().map(([x, y]) => [x, y + thickness]);
  return `M${[...front, ...back].map(([x, y]) => `${x} ${y}`).join('L')}Z`;
}

function lightRays(cx: number, cy: number, length: number): string {
  const halfWidth = (Math.PI / RAY_COUNT) * 0.42;
  return Array.from({ length: RAY_COUNT }, (_, i) => {
    // Turned half a step, so no ray points straight up behind the hero's head.
    const angle = ((i + 0.5) / RAY_COUNT) * Math.PI * 2;
    const tip = (offset: number) => `${cx + Math.cos(angle + offset) * length} ${cy + Math.sin(angle + offset) * length}`;
    return `M${cx} ${cy}L${tip(-halfWidth)}L${tip(halfWidth)}Z`;
  }).join('');
}

/** The hero's place on the card: feet on the podium, as big as fits, and small while its level is low. */
function placeHero(slug: string, tier: number, width: number, height: number, groundY: number) {
  const frame = getHeroFrame(slug, tier);
  if (!frame) return null;
  const grown = 0.64 + 0.36 * ((tier - 1) / (HERO_TIER_COUNT - 1));
  const widerHalf = Math.max(frame.centerX, frame.width - frame.centerX);
  const scale = Math.min(
    (height * 0.53 * grown) / frame.height,
    (width * 0.47) / widerHalf,
    // Keeps the tiniest forms from being blown up into giants.
    height * 0.0124,
  );
  const lift = getHeroTraits(slug).motion.hovers ? height * 0.018 : 0;
  return {
    width: frame.width * scale,
    height: frame.height * scale,
    left: width / 2 - frame.centerX * scale,
    top: groundY - lift - frame.height * scale,
  };
}

interface HeroPostCardProps {
  moment: HeroMoment;
  width: number;
}

/**
 * The picture a hero moment is posted as. It has to be a still made of plain
 * views and SVG: the living HeroStage is a GPU canvas, and expo-image can hold
 * bitmaps that a screenshot can't draw on Android, hence React Native's Image.
 * Everything, text included, scales with `width`, because it's a picture.
 */
export function HeroPostCard({ moment, width }: HeroPostCardProps) {
  const { kind, hero } = moment;
  const height = width / ASPECT_RATIO;
  const tier = momentTier(kind);
  const isMaxed = kind === 'maxed';
  const sprite = getHeroSprite(hero.slug, tier);
  const { accent, spark } = getHeroTraits(hero.slug);
  const rarityColor = RARITY_COLORS[hero.rarity] ?? AuroraColors.textMuted;

  const scene = useMemo(() => {
    const centerX = width / 2;
    const groundY = height * 0.6;
    const radius = width * 0.27;
    const placed = placeHero(hero.slug, tier, width, height, groundY);
    // Behind the hero's middle, so a small one isn't left standing under its own light.
    const lightY = placed ? placed.top + placed.height / 2 : height * 0.34;
    return {
      centerX,
      groundY,
      radius,
      lightY,
      top: groundHex(centerX, groundY, radius),
      inner: groundHex(centerX, groundY, radius * 0.8),
      side: podiumSide(centerX, groundY, radius, radius * 0.17),
      rays: lightRays(centerX, lightY, height),
      hero: placed,
    };
  }, [hero.slug, tier, width, height]);

  return (
    <View style={[styles.card, { width, height }]}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="glow" gradientUnits="userSpaceOnUse" cx={scene.centerX} cy={scene.lightY} r={width * 0.62}>
            <Stop offset="0" stopColor={accent} stopOpacity={0.62} />
            <Stop offset="0.45" stopColor={accent} stopOpacity={0.24} />
            <Stop offset="1" stopColor={accent} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="rays" gradientUnits="userSpaceOnUse" cx={scene.centerX} cy={scene.lightY} r={width * 0.66}>
            <Stop offset="0" stopColor={spark} stopOpacity={0.5} />
            <Stop offset="0.45" stopColor={accent} stopOpacity={0.26} />
            <Stop offset="1" stopColor={accent} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="podium" gradientUnits="userSpaceOnUse" cx={scene.centerX} cy={scene.groundY} r={scene.radius}>
            <Stop offset="0" stopColor={accent} stopOpacity={0.55} />
            <Stop offset="1" stopColor={accent} stopOpacity={0.1} />
          </RadialGradient>
        </Defs>

        <Rect width={width} height={height} fill="url(#glow)" />
        {isMaxed && <Path d={scene.rays} fill="url(#rays)" />}

        <Path d={scene.side} fill={AuroraColors.bgElevated} stroke={rarityColor} strokeWidth={1.5} strokeLinejoin="round" />
        <Path d={scene.top} fill={AuroraColors.surfaceSolid} />
        <Path d={scene.top} fill="url(#podium)" stroke={rarityColor} strokeWidth={1.5} strokeLinejoin="round" />
        <Path d={scene.inner} fill="none" stroke={accent} strokeWidth={1.5} strokeOpacity={0.5} />
        <Ellipse
          cx={scene.centerX}
          cy={scene.groundY}
          rx={scene.radius * 0.42}
          ry={scene.radius * 0.42 * PERSPECTIVE}
          fill="#000000"
          fillOpacity={0.45}
        />
      </Svg>

      {sprite && scene.hero && <Image source={sprite} style={[styles.hero, scene.hero]} resizeMode="stretch" fadeDuration={0} />}

      <View style={[styles.texts, { top: height * 0.725, paddingHorizontal: width * 0.06 }]}>
        <ThemedText
          type="h1"
          allowFontScaling={false}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[styles.centered, { fontSize: width * 0.085, lineHeight: width * 0.104 }]}>
          {hero.name}
        </ThemedText>
        <ThemedText
          type="bodyBold"
          allowFontScaling={false}
          style={[styles.centered, { color: rarityColor, fontSize: width * 0.042, lineHeight: width * 0.058 }]}>
          {isMaxed ? `Max level ${hero.rarity} hero` : `New ${hero.rarity} hero`}
        </ThemedText>
        {isMaxed && (
          <View style={[styles.levelBar, { marginTop: width * 0.028 }]}>
            {Array.from({ length: HERO_TIER_COUNT }, (_, i) => (
              <View key={i} style={[styles.levelStep, { height: width * 0.016, backgroundColor: rarityColor }]} />
            ))}
          </View>
        )}
      </View>

      <View style={[styles.branding, { bottom: height * 0.03 }]}>
        <IconSymbol name="hexagon.fill" size={width * 0.032} color={AuroraColors.primary} />
        <ThemedText
          type="caption"
          allowFontScaling={false}
          style={{ color: AuroraColors.textMuted, fontSize: width * 0.034, lineHeight: width * 0.046 }}>
          ZoneRuns
        </ThemedText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: AuroraColors.mapBase, overflow: 'hidden' },
  hero: { position: 'absolute' },
  texts: { position: 'absolute', left: 0, right: 0 },
  centered: { textAlign: 'center' },
  levelBar: { flexDirection: 'row', gap: 3 },
  levelStep: { flex: 1, borderRadius: 2 },
  branding: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
});
