import { bannerItems, frameItems, heroItems, lookWith, nearestHero, nextStep, packBuys, packFor } from '@/components/store/store-items';
import { COIN_PACKS, yearlySaving } from '@/constants/store-products';
import type { ProfileCard } from '@/services/profileCardService';
import type { MyHero } from '@/services/supabase';

const hero = (slug: string, rarity: MyHero['rarity'], unlock_cost: number, owned = false): MyHero =>
  ({ hero_id: `id-${slug}`, slug, name: slug, rarity, unlock_cost, owned, tier: owned ? 1 : null, is_active: false }) as MyHero;

const heroes = [
  hero('angel', 'common', 30, true),
  hero('cleric', 'common', 30),
  hero('oracle', 'rare', 75),
  hero('kitsune', 'epic', 150),
  hero('phoenix', 'legendary', 300),
];

describe('heroes', () => {
  it('show the most precious first and what is already theirs last', () => {
    expect(heroItems(heroes).map(({ slug }) => slug)).toEqual(['phoenix', 'kitsune', 'oracle', 'cleric', 'angel']);
  });

  it('are nearly theirs when the fewest coins are missing', () => {
    expect(nearestHero(heroItems(heroes), 0)?.slug).toBe('cleric');
    expect(nearestHero(heroItems(heroes), 80)?.slug).toBe('kitsune');
  });

  it('suggest the most precious one when they can pay for all of them', () => {
    expect(nearestHero(heroItems(heroes), 300)?.slug).toBe('phoenix');
  });

  it('suggest nothing once every hero is theirs', () => {
    expect(nearestHero(heroItems([hero('angel', 'common', 30, true)]), 500)).toBeNull();
  });
});

describe('what to do about an item', () => {
  const [plain, dawn, night] = bannerItems(
    [
      { slug: 'plain', name: 'Plain', coinCost: 0, premiumOnly: false, owned: false },
      { slug: 'dawn', name: 'Dawn', coinCost: 100, premiumOnly: false, owned: false },
      { slug: 'night', name: 'Night', coinCost: 0, premiumOnly: true, owned: false },
    ],
    { banner_theme: 'plain' } as ProfileCard,
  );
  const [aurora, frost] = frameItems(
    [
      { slug: 'aurora', name: 'Aurora', coinCost: 0, owned: true },
      { slug: 'frost', name: 'Frost', coinCost: 150, owned: false },
    ],
    null,
  );

  it('is buying it with exactly enough coins, and getting coins with one less', () => {
    expect(nextStep(dawn, { isPremium: false, coins: 100 })).toBe('buy');
    expect(nextStep(dawn, { isPremium: false, coins: 99 })).toBe('coins');
  });

  it('is getting Premium first, however many coins they have', () => {
    expect(nextStep(night, { isPremium: false, coins: 999 })).toBe('premium');
    expect(nextStep(aurora, { isPremium: false, coins: 999 })).toBe('premium');
    expect(nextStep(frost, { isPremium: false, coins: 999 })).toBe('premium');
  });

  it('is putting it on once they can, and nothing when it already is', () => {
    expect(nextStep(night, { isPremium: true, coins: 0 })).toBe('use');
    expect(nextStep(aurora, { isPremium: true, coins: 0 })).toBe('use');
    expect(nextStep(plain, { isPremium: false, coins: 0 })).toBe('none');
  });

  it('saves the right part of the look', () => {
    expect(lookWith(dawn)).toEqual({ banner: 'dawn' });
    expect(lookWith(frost)).toEqual({ frame: 'frost' });
    expect(lookWith(heroItems(heroes)[0])).toEqual({ heroId: 'id-phoenix' });
  });
});

describe('coin packs', () => {
  it('are the smallest one that covers what is missing', () => {
    expect(packFor(1, COIN_PACKS)?.coins).toBe(100);
    expect(packFor(100, COIN_PACKS)?.coins).toBe(100);
    expect(packFor(101, COIN_PACKS)?.coins).toBe(550);
    expect(packFor(5000, COIN_PACKS)).toBeUndefined();
  });

  it('say what they buy', () => {
    expect(packBuys(100, heroes)).toBe('A Rare hero, and 25 left');
    expect(packBuys(160, heroes)).toBe('An Epic hero, and 10 left');
    expect(packBuys(1200, heroes)).toBe('4 Legendary heroes');
    expect(packBuys(10, heroes)).toBeNull();
    expect(packBuys(100, [])).toBeNull();
  });
});

describe('what a year saves', () => {
  it('is worked out from the two prices, rounded down', () => {
    expect(yearlySaving(3.99, 29.99)).toBe(37);
    expect(yearlySaving(4.99, 39.99)).toBe(33);
  });

  it('is left out when a price is missing or nothing is saved', () => {
    expect(yearlySaving(undefined, 29.99)).toBeNull();
    expect(yearlySaving(3.99, undefined)).toBeNull();
    expect(yearlySaving(1, 12)).toBeNull();
    expect(yearlySaving(1, 20)).toBeNull();
  });
});
