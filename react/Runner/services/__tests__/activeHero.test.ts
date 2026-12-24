import { heroSaved, putHeroOnProfile } from '../activeHero';
import { setActiveHero } from '../heroesService';
import { cacheMyCard, getCachedMyCard, type ProfileCard } from '../profileCardService';
import type { MyHero } from '../supabase';

jest.mock('../heroesService', () => ({ setActiveHero: jest.fn() }));
jest.mock('../profileCardService', () => ({ cacheMyCard: jest.fn(), getCachedMyCard: jest.fn() }));
jest.mock('../trailColorService', () => ({ DEFAULT_TRAIL_COLOR: '#000000' }));

const hero = (slug: string) => ({ hero_id: slug, slug, name: slug, rarity: 'rare', tier: 3, owned: true }) as MyHero;
const save = jest.mocked(setActiveHero);

beforeEach(() => {
  jest.clearAllMocks();
  save.mockResolvedValue({ success: true });
  jest.mocked(getCachedMyCard).mockResolvedValue({ id: 'me', hero: null } as ProfileCard);
});

it('puts the new hero on the card the profile starts with', async () => {
  await putHeroOnProfile(hero('angel'));
  expect(cacheMyCard).toHaveBeenCalledWith(expect.objectContaining({ hero: expect.objectContaining({ slug: 'angel', tier: 3 }) }));
});

it('leaves the card alone when the server says no', async () => {
  save.mockResolvedValue({ success: false });
  expect((await putHeroOnProfile(hero('angel'))).success).toBe(false);
  expect(cacheMyCard).not.toHaveBeenCalled();
});

it('makes the profile wait, and saves quick taps in the order they came', async () => {
  let answer: (result: { success: boolean }) => void = () => {};
  save.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  const first = putHeroOnProfile(hero('angel'));
  const second = putHeroOnProfile(hero('dragon'));
  let isSaved = false;
  const waiting = heroSaved().then(() => { isSaved = true; });
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(save.mock.calls).toEqual([['angel']]);
  expect(isSaved).toBe(false);

  answer({ success: true });
  await Promise.all([first, second, waiting]);
  expect(save.mock.calls).toEqual([['angel'], ['dragon']]);
  expect(jest.mocked(cacheMyCard).mock.lastCall?.[0].hero?.slug).toBe('dragon');
});
