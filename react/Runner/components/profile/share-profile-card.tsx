import { Image, StyleSheet, View } from 'react-native';
import Svg, { Defs, Ellipse, RadialGradient, Rect, Stop } from 'react-native-svg';

import { TileBanner } from '@/components/profile/tile-banner';
import { ThemedText } from '@/components/themed-text';
import { CertifiedBadge } from '@/components/ui/certified-badge';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { getHeroFrame, getHeroSprite } from '@/constants/hero-sprites';
import { AuroraColors } from '@/constants/theme';
import type { ProfileCard } from '@/services/profileCardService';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

/** The feed shows pictures in a frame of this shape, so the card fills it exactly. */
const ASPECT_RATIO = 0.8;
/** Where the hero stands, as a share of the height. */
const GROUND = 0.66;

export const formatTiles = (tiles: number) => `${tiles.toLocaleString('en-US')} ${tiles === 1 ? 'tile' : 'tiles'}`;

function placeHero(slug: string, tier: number, width: number, height: number) {
  const frame = getHeroFrame(slug, tier);
  if (!frame) return null;
  const widerHalf = Math.max(frame.centerX, frame.width - frame.centerX);
  const scale = Math.min(
    (height * 0.46) / frame.height,
    (width * 0.42) / widerHalf,
    // Keeps the tiniest forms from being blown up into giants.
    height * 0.0124,
  );
  return {
    width: frame.width * scale,
    height: frame.height * scale,
    left: width / 2 - frame.centerX * scale,
    top: height * GROUND - frame.height * scale,
  };
}

/**
 * The picture a profile is shared as. Only plain views, SVG and React Native's
 * Image: expo-image and GPU canvases come out empty in a capture. It leaves
 * out where the runner lives, because it goes to people outside the app.
 * Everything, text included, scales with `width`, because it's a picture.
 */
export function ShareProfileCard({ card, width }: { card: ProfileCard; width: number }) {
  const height = width / ASPECT_RATIO;
  const color = card.trail_color ?? DEFAULT_TRAIL_COLOR;
  const { hero } = card;
  const sprite = hero && getHeroSprite(hero.slug, hero.tier);
  const placed = hero && placeHero(hero.slug, hero.tier, width, height);
  const name = card.display_name || card.username;

  return (
    <View style={[styles.card, { width, height }]}>
      <TileBanner
        tiles={card.cells}
        color={color}
        skin={card.hex_skin}
        theme={card.banner_theme}
        width={width}
        height={height}
        focusY={0.42}
        fadeFrom={0.55}
      />
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Defs>
          <RadialGradient id="glow" gradientUnits="userSpaceOnUse" cx={width / 2} cy={height * 0.44} r={width * 0.6}>
            <Stop offset={0} stopColor={color} stopOpacity={0.35} />
            <Stop offset={1} stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={width} height={height} fill="url(#glow)" />
        {placed && (
          <Ellipse
            cx={width / 2}
            cy={height * GROUND}
            rx={width * 0.16}
            ry={width * 0.035}
            fill={AuroraColors.mapBase}
            fillOpacity={0.6}
          />
        )}
      </Svg>

      {sprite && placed && <Image source={sprite} style={[styles.hero, placed]} resizeMode="stretch" fadeDuration={0} />}

      <View style={[styles.bottom, { left: width * 0.06, right: width * 0.06, bottom: width * 0.055, gap: width * 0.04 }]}>
        <View style={styles.texts}>
          {card.tiles > 0 && (
            <ThemedText
              type="h1"
              allowFontScaling={false}
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{ fontSize: width * 0.115, lineHeight: width * 0.138 }}>
              {formatTiles(card.tiles)}
            </ThemedText>
          )}
          <View style={[styles.nameRow, { gap: width * 0.014 }]}>
            <ThemedText
              type="bodyBold"
              allowFontScaling={false}
              numberOfLines={1}
              style={[styles.name, { fontSize: width * 0.05, lineHeight: width * 0.068 }]}>
              {name}
            </ThemedText>
            {card.is_premium && <CertifiedBadge size={width * 0.045} />}
          </View>
        </View>
        <View style={styles.branding}>
          <IconSymbol name="hexagon.fill" size={width * 0.036} color={AuroraColors.primary} />
          <ThemedText
            type="caption"
            allowFontScaling={false}
            style={{ color: AuroraColors.textMuted, fontSize: width * 0.038, lineHeight: width * 0.068 }}>
            ZoneRuns
          </ThemedText>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: AuroraColors.mapBase, overflow: 'hidden' },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  name: { flexShrink: 1 },
  hero: { position: 'absolute' },
  bottom: { position: 'absolute', flexDirection: 'row', alignItems: 'flex-end' },
  texts: { flex: 1 },
  branding: { flexDirection: 'row', alignItems: 'center', gap: 4 },
});
