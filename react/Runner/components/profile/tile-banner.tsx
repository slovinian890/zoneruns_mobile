import { memo, useMemo } from 'react';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { layoutBanner, tileOpacity, type BannerHex, type BannerLayout } from '@/components/profile/banner-layout';
import { BANNER_THEME_COLORS } from '@/constants/banner-themes';
import { HEX_SKIN_STOPS } from '@/constants/hex-skins';
import { AuroraColors } from '@/constants/theme';
import type { ProfileTile } from '@/services/profileCardService';
import type { PremiumHexSkin } from '@/services/supabase';

interface TileBannerProps {
  tiles: ProfileTile[];
  /** The runner's trail colour. */
  color: string;
  /** A Premium skin replaces the trail colour. */
  skin?: PremiumHexSkin;
  /** A slug from public.banner_themes. */
  theme?: string;
  width: number;
  height: number;
  /** Where the middle of the territory goes, as a share of the height. */
  focusY?: number;
  /** Where the hexes start to fade out towards the bottom, as a share of the height. 1 for no fade. */
  fadeFrom?: number;
}

/** Hexes are drawn a little smaller than their place on the grid, which leaves the lines between them. */
const HEX_SCALE = 0.93;
const EMPTY_OPACITY = 0.045;
const THEME_OPACITY = 0.6;
/** Hexes this close in opacity share one path, so a banner is a handful of paths and not hundreds. */
const OPACITY_STEPS = 24;

interface HexGroup {
  opacity: number;
  path: string;
}

/** Draws hexes of about the same opacity as one path. */
function groupHexes<T extends BannerHex>(hexes: T[], radius: number, opacityOf: (hex: T) => number): HexGroup[] {
  const r = radius * HEX_SCALE;
  const half = (r / 2).toFixed(2);
  const rise = ((r * Math.sqrt(3)) / 2).toFixed(2);
  // From the right corner, clockwise.
  const outline = `l-${half} ${rise}h-${r.toFixed(2)}l-${half} -${rise}l${half} -${rise}h${r.toFixed(2)}z`;

  const paths = new Map<number, string>();
  for (const hex of hexes) {
    const step = Math.round(opacityOf(hex) * OPACITY_STEPS);
    if (step === 0) continue;
    paths.set(step, `${paths.get(step) ?? ''}M${(hex.x + r).toFixed(1)} ${hex.y.toFixed(1)}${outline}`);
  }
  return [...paths].map(([step, path]) => ({ opacity: step / OPACITY_STEPS, path }));
}

function groupBanner({ radius, owned, empty }: BannerLayout, height: number, fadeFrom: number) {
  const fade = (y: number) => {
    const past = (y / height - fadeFrom) / (1 - fadeFrom || 1);
    return 1 - Math.min(1, Math.max(0, past));
  };
  return {
    // Stored as a share of EMPTY_OPACITY, or the steps would be too coarse for something this faint.
    empty: groupHexes(empty, radius, ({ y }) => fade(y)),
    owned: groupHexes(owned, radius, (hex) => tileOpacity(hex) * fade(hex.y)),
  };
}

/**
 * The runner's own tiles as a picture, behind the hero on a profile. The
 * bottom fades out, so it needs no edge of its own. Drawn with SVG only: it is
 * also captured into the shared profile picture.
 */
export const TileBanner = memo(function TileBanner({
  tiles,
  color,
  skin = 'solid',
  theme = 'plain',
  width,
  height,
  focusY,
  fadeFrom = 0.45,
}: TileBannerProps) {
  const groups = useMemo(
    () => groupBanner(layoutBanner(tiles, { width, height, focusY }), height, fadeFrom),
    [tiles, width, height, focusY, fadeFrom],
  );
  const themeColors = BANNER_THEME_COLORS[theme];
  const skinStops = skin === 'solid' ? null : HEX_SKIN_STOPS[skin];

  return (
    <Svg width={width} height={height} accessible={false}>
      <Defs>
        {themeColors && (
          <LinearGradient id="theme" gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={height * 0.17} y2={height * 0.97}>
            <Stop offset={0} stopColor={themeColors[0]} stopOpacity={THEME_OPACITY} />
            <Stop offset={0.65} stopColor={themeColors[1]} stopOpacity={THEME_OPACITY * 0.6} />
            <Stop offset={1} stopColor={themeColors[1]} stopOpacity={0} />
          </LinearGradient>
        )}
        {skinStops && (
          <LinearGradient id="skin" gradientUnits="userSpaceOnUse" x1={0} y1={0} x2={width} y2={height}>
            {skinStops.map((stop, i) => (
              <Stop key={i} offset={i / (skinStops.length - 1)} stopColor={stop} />
            ))}
          </LinearGradient>
        )}
      </Defs>
      {themeColors && <Rect width={width} height={height} fill="url(#theme)" />}
      {groups.empty.map(({ opacity, path }) => (
        <Path key={`empty-${opacity}`} d={path} fill={AuroraColors.text} fillOpacity={opacity * EMPTY_OPACITY} />
      ))}
      {groups.owned.map(({ opacity, path }) => (
        <Path key={`owned-${opacity}`} d={path} fill={skinStops ? 'url(#skin)' : color} fillOpacity={opacity} />
      ))}
    </Svg>
  );
});
