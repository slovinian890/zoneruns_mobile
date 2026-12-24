/** The rules behind the Customize screen: what a look is, what changed in it, and what stands in the way of saving it. */
import { NO_FRAME } from '@/constants/avatar-frames';
import type { PremiumLead } from '@/services/premiumRequest';
import type { ProfileCard } from '@/services/profileCardService';
import type { BannerTheme, LookChanges, PhotoFrame } from '@/services/profileLookService';
import type { MyHero } from '@/services/supabase';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

export type Look = Required<Omit<LookChanges, 'heroId'>> & Pick<LookChanges, 'heroId'>;

export const lookOf = (card: ProfileCard): Look => ({
  trailColor: card.trail_color ?? DEFAULT_TRAIL_COLOR,
  hexSkin: card.hex_skin,
  banner: card.banner_theme,
  frame: card.frame ?? NO_FRAME,
  heroId: card.hero?.id,
});

/**
 * The picks that differ from what the profile has now. Only these may be sent:
 * the server keeps the skin and the frame of a lapsed Premium for later, and
 * sending the plain ones that show meanwhile would overwrite them.
 */
export function changesIn(picks: LookChanges, card: ProfileCard): LookChanges {
  const now = lookOf(card);
  const changes: LookChanges = {};
  if (picks.trailColor && picks.trailColor.toLowerCase() !== now.trailColor.toLowerCase()) changes.trailColor = picks.trailColor;
  if (picks.hexSkin && picks.hexSkin !== now.hexSkin) changes.hexSkin = picks.hexSkin;
  if (picks.banner && picks.banner !== now.banner) changes.banner = picks.banner;
  if (picks.frame && picks.frame !== now.frame) changes.frame = picks.frame;
  if (picks.heroId && picks.heroId !== now.heroId) changes.heroId = picks.heroId;
  return changes;
}

export interface PremiumPick {
  lead: PremiumLead;
  /** The skin, frame or banner they picked. */
  pick: string;
}

/** What the Premium popup should open with, or null when these changes don't need Premium. */
export function premiumPickIn(changes: LookChanges, themes: BannerTheme[]): PremiumPick | null {
  if (changes.hexSkin && changes.hexSkin !== 'solid') return { lead: 'skins', pick: changes.hexSkin };
  if (changes.frame && changes.frame !== NO_FRAME) return { lead: 'frames', pick: changes.frame };
  const banner = themes.find(({ slug }) => slug === changes.banner);
  return banner?.premiumOnly ? { lead: 'banner', pick: banner.slug } : null;
}

export interface Purchase {
  kind: 'banner' | 'frame';
  slug: string;
  name: string;
  coinCost: number;
}

/** What has to be bought before these changes can be saved: a banner, a frame, both or nothing. */
export function purchasesIn(changes: LookChanges, themes: BannerTheme[], frames: PhotoFrame[]): Purchase[] {
  const find = (kind: Purchase['kind'], items: (BannerTheme | PhotoFrame)[]) =>
    items
      .filter(({ slug, coinCost, owned }) => slug === changes[kind] && coinCost > 0 && !owned)
      .map(({ slug, name, coinCost }) => ({ kind, slug, name, coinCost }));
  return [...find('banner', themes), ...find('frame', frames)];
}

export function withLook(card: ProfileCard, changes: LookChanges, heroes: MyHero[]): ProfileCard {
  const hero = heroes.find(({ hero_id }) => hero_id === changes.heroId);
  return {
    ...card,
    trail_color: changes.trailColor ?? card.trail_color,
    hex_skin: changes.hexSkin ?? card.hex_skin,
    banner_theme: changes.banner ?? card.banner_theme,
    frame: changes.frame === NO_FRAME ? null : (changes.frame ?? card.frame),
    hero: hero ? { id: hero.hero_id, slug: hero.slug, name: hero.name, rarity: hero.rarity, tier: hero.tier ?? 1 } : card.hero,
  };
}
