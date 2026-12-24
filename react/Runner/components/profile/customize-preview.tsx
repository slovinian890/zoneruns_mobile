import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { HeroSprite } from '@/components/hero-sprite';
import { TileBanner } from '@/components/profile/tile-banner';
import { Avatar } from '@/components/ui/avatar';
import { AuroraColors } from '@/constants/theme';
import type { ProfileCard } from '@/services/profileCardService';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

const HEIGHT = 190;
const HERO_SIZE = 116;
const PHOTO_SIZE = 104;
const TRAIL_LOOP = 'M40 150 C70 60 120 40 160 70 S230 110 215 150 S120 175 40 150';

/** Moves a #rrggbb colour 35% of the way to white, so the trail stands out from tiles of the same colour. */
function lighter(hex: string): string {
  const channels = [1, 3, 5].map((start) => {
    const value = parseInt(hex.slice(start, start + 2), 16);
    return Math.round(value + (255 - value) * 0.35);
  });
  return `rgb(${channels.join(', ')})`;
}

interface CustomizePreviewProps {
  card: ProfileCard;
  width: number;
  /** Shows the photo in its frame instead of the hero and the trail. */
  showPhoto?: boolean;
}

/** The runner's own tiles, trail and hero in the look they're trying on. */
export function CustomizePreview({ card, width, showPhoto }: CustomizePreviewProps) {
  const color = card.trail_color ?? DEFAULT_TRAIL_COLOR;
  return (
    <View
      style={[styles.preview, { width }]}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Preview of your look">
      <TileBanner
        tiles={card.cells}
        color={color}
        skin={card.hex_skin}
        theme={card.banner_theme}
        width={width}
        height={HEIGHT}
        fadeFrom={1}
      />
      {showPhoto ? (
        <View style={styles.center}>
          <Avatar uri={card.avatar_url} size={PHOTO_SIZE} frame={card.frame} animatedFrame />
        </View>
      ) : (
        <Svg width={width} height={HEIGHT} viewBox="0 0 270 190" style={StyleSheet.absoluteFill}>
          <Path d={TRAIL_LOOP} fill="none" stroke={lighter(color)} strokeWidth={5} strokeLinejoin="round" strokeLinecap="round" />
        </Svg>
      )}
      {!showPhoto && card.hero && (
        <View style={styles.center}>
          <HeroSprite slug={card.hero.slug} tier={card.hero.tier} size={HERO_SIZE} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { height: HEIGHT, borderRadius: 20, overflow: 'hidden', backgroundColor: AuroraColors.mapBase },
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
});
