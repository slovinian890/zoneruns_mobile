/** The hero on the runner's profile, changed from the Heroes screen. */
import { withLook } from '@/components/profile/customize-look';
import { setActiveHero } from '@/services/heroesService';
import { cacheMyCard, getCachedMyCard } from '@/services/profileCardService';
import type { HeroActionResult, MyHero } from '@/services/supabase';

let saving: Promise<unknown> = Promise.resolve();

/** Settles once the last change has reached the server. Before that, it still answers with the old hero. */
export const heroSaved = (): Promise<unknown> => saving;

async function save(hero: MyHero): Promise<HeroActionResult> {
  const result = await setActiveHero(hero.hero_id);
  // Profile starts with the card the phone remembers, so the new hero has to be on it.
  const card = result.success ? await getCachedMyCard() : null;
  if (card) cacheMyCard(withLook(card, { heroId: hero.hero_id }, [hero]));
  return result;
}

/** One at a time, so the hero tapped last is also the one that stays. */
export function putHeroOnProfile(hero: MyHero): Promise<HeroActionResult> {
  const result = saving.then(() => save(hero));
  saving = result.catch(() => undefined);
  return result;
}
