import type { PremiumHexSkin } from '@/services/supabase';

/** Gradient of each premium hex skin. The Profile swatches and the Compete map both draw from this, so a tile looks like the skin that was picked. */
export const HEX_SKIN_STOPS: Record<Exclude<PremiumHexSkin, 'solid'>, string[]> = {
  rainbow: ['#FF3B30', '#FF9500', '#FFE000', '#34C759', '#0A84FF', '#AF52DE'],
  gold: ['#8a6a00', '#FFD700', '#FFF4C2', '#FFD700'],
  sparkle: ['#5BA3C9', '#FFFFFF', '#BFE9FF', '#FFFFFF'],
};

/** For places too small for a gradient: the color of it that stands out on a dark map. */
const HEX_SKIN_COLOR: Record<keyof typeof HEX_SKIN_STOPS, string> = {
  rainbow: '#FF9500',
  gold: '#FFD700',
  sparkle: '#BFE9FF',
};

export interface TileLook {
  /** One color, or the gradient of a skin. */
  colors: string[];
  /** The one to use where only one fits. */
  color: string;
}

export const tileLookOf = (skin: PremiumHexSkin | null | undefined, trailColor: string): TileLook =>
  skin && skin !== 'solid' ? { colors: HEX_SKIN_STOPS[skin], color: HEX_SKIN_COLOR[skin] } : { colors: [trailColor], color: trailColor };
