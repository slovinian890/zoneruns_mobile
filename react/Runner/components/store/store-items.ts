/** The rules behind the Store: what's for sale, what stands in the way of having it, and which coin pack helps. */
import type { CoinPack } from '@/constants/store-products';
import type { ProfileCard } from '@/services/profileCardService';
import type { BannerTheme, LookChanges, PhotoFrame } from '@/services/profileLookService';
import type { HeroRarity, MyHero } from '@/services/supabase';

export interface StoreItem {
  kind: 'hero' | 'frame' | 'banner';
  /** Unique within its kind. */
  slug: string;
  name: string;
  /** 0 for what comes with Premium. */
  coinCost: number;
  owned: boolean;
  needsPremium: boolean;
  /** On the profile right now. */
  inUse: boolean;
  /** Only for heroes. */
  hero?: MyHero;
}

const RARITIES: HeroRarity[] = ['common', 'rare', 'epic', 'legendary'];

/** The most precious first. What they already have goes to the end. */
const forSaleFirst = (a: StoreItem, b: StoreItem) => Number(a.owned) - Number(b.owned) || b.coinCost - a.coinCost;

export const heroItems = (heroes: MyHero[]): StoreItem[] =>
  heroes
    .map((hero): StoreItem => ({
      kind: 'hero',
      slug: hero.slug,
      name: hero.name,
      coinCost: hero.unlock_cost,
      owned: hero.owned,
      needsPremium: false,
      inUse: hero.is_active,
      hero,
    }))
    .sort(forSaleFirst);

export const frameItems = (frames: PhotoFrame[], card: ProfileCard | null): StoreItem[] =>
  frames.map((frame) => ({
    kind: 'frame',
    slug: frame.slug,
    name: frame.name,
    coinCost: frame.coinCost,
    owned: frame.owned,
    needsPremium: true,
    inUse: card?.frame === frame.slug,
  }));

export const bannerItems = (themes: BannerTheme[], card: ProfileCard | null): StoreItem[] =>
  themes.map((theme) => ({
    kind: 'banner',
    slug: theme.slug,
    name: theme.name,
    coinCost: theme.coinCost,
    owned: theme.owned || theme.coinCost === 0,
    needsPremium: theme.premiumOnly,
    inUse: card?.banner_theme === theme.slug,
  }));

/** The one thing to do about an item: get Premium, get coins, buy it, put it on, or nothing. */
export type NextStep = 'premium' | 'coins' | 'buy' | 'use' | 'none';

export function nextStep(item: StoreItem, { isPremium, coins }: { isPremium: boolean; coins: number }): NextStep {
  if (item.needsPremium && !isPremium) return 'premium';
  if (!item.owned) return coins < item.coinCost ? 'coins' : 'buy';
  return item.inUse ? 'none' : 'use';
}

/** What to save to put an item on the profile. */
export function lookWith({ kind, slug, hero }: StoreItem): LookChanges {
  if (kind === 'hero') return { heroId: hero?.hero_id };
  return kind === 'frame' ? { frame: slug } : { banner: slug };
}

/**
 * The hero to show as nearly theirs: the one that needs the fewest more coins.
 * When they can pay for all of them, the most precious one. Null once they own
 * every hero.
 */
export function nearestHero(items: StoreItem[], coins: number): StoreItem | null {
  const missing = items.filter(({ owned }) => !owned);
  const tooDear = missing.filter(({ coinCost }) => coinCost > coins);
  if (tooDear.length > 0) return tooDear.reduce((best, item) => (item.coinCost < best.coinCost ? item : best));
  return missing.reduce<StoreItem | null>((best, item) => (!best || item.coinCost > best.coinCost ? item : best), null);
}

/** The smallest pack that covers what's missing. */
export const packFor = (missingCoins: number, packs: CoinPack[]): CoinPack | undefined =>
  packs.filter(({ coins }) => coins >= missingCoins).sort((a, b) => a.coins - b.coins)[0];

/** What a pack is worth in heroes, such as "4 Legendary heroes". Null while the heroes aren't loaded. */
export function packBuys(coins: number, heroes: Pick<MyHero, 'rarity' | 'unlock_cost'>[]): string | null {
  for (const rarity of [...RARITIES].reverse()) {
    const cost = heroes.find((hero) => hero.rarity === rarity)?.unlock_cost;
    if (!cost || cost > coins) continue;
    const count = Math.floor(coins / cost);
    const left = coins - count * cost;
    const name = `${rarity[0].toUpperCase()}${rarity.slice(1)}`;
    const worth = count > 1 ? `${count} ${name} heroes` : `${rarity === 'epic' ? 'An' : 'A'} ${name} hero`;
    return left > 0 ? `${worth}, and ${left} left` : worth;
  }
  return null;
}
