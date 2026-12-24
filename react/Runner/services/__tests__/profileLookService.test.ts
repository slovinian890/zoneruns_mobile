import {
  buyBanner,
  buyFrame,
  getBannerThemes,
  getMyTitles,
  getPhotoFrames,
  MAX_SHOWCASE_ITEMS,
  saveProfileLook,
  setMyShowcase,
  setMyTitle,
  type LookChanges,
} from '../profileLookService';
import { supabase, type ShowcaseRef } from '../supabase';

jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));

const rpc = supabase.rpc as unknown as jest.Mock;
const from = supabase.from as unknown as jest.Mock;
const order = jest.fn();
const select = jest.fn(() => ({ order }));

const NETWORK_ERROR = { data: null, error: { message: 'Network request failed' } };
const serverAnswers = (data: unknown) => rpc.mockResolvedValue({ data, error: null });

/** What really goes over the wire: JSON leaves out everything that is undefined. */
const sentParams = () => JSON.parse(JSON.stringify(rpc.mock.calls[0][1]));

const FAILURES: [string, (call: jest.Mock) => void][] = [
  ['the server answers with an error', (call) => call.mockResolvedValue(NETWORK_ERROR)],
  ['the call itself breaks', (call) => call.mockRejectedValue(new Error('offline'))],
];

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  rpc.mockReset();
  order.mockReset();
  from.mockReset().mockReturnValue({ select });
});

afterEach(() => jest.restoreAllMocks());

describe('getBannerThemes', () => {
  const row = (slug: string, coin_cost: number, premium_only: boolean, bought = false) => ({
    slug,
    name: slug.toUpperCase(),
    coin_cost,
    premium_only,
    user_banners: bought ? [{ theme_slug: slug }] : [],
  });

  it('counts free and bought banners as owned, and never a Premium one', async () => {
    order.mockResolvedValue({
      data: [row('plain', 0, false), row('dawn', 100, false, true), row('sunset', 150, false), row('night', 0, true)],
      error: null,
    });

    const themes = await getBannerThemes();
    expect(themes!.map(({ slug, owned }) => [slug, owned])).toEqual([
      ['plain', true],
      ['dawn', true],
      ['sunset', false],
      ['night', false],
    ]);
    expect(themes![2]).toEqual({ slug: 'sunset', name: 'SUNSET', coinCost: 150, premiumOnly: false, owned: false });
  });

  it('asks for them in the order to show them', async () => {
    order.mockResolvedValue({ data: [], error: null });
    expect(await getBannerThemes()).toEqual([]);
    expect(from).toHaveBeenCalledWith('banner_themes');
    expect(order).toHaveBeenCalledWith('sort_order');
  });

  it.each(FAILURES)('is null when %s', async (_, breakIt) => {
    breakIt(order);
    expect(await getBannerThemes()).toBeNull();
  });
});

describe('getPhotoFrames', () => {
  const row = (slug: string, coin_cost: number, bought = false) => ({
    slug,
    name: slug.toUpperCase(),
    coin_cost,
    user_frames: bought ? [{ frame_slug: slug }] : [],
  });

  it('counts included and bought frames as owned, in the order to show them', async () => {
    order.mockResolvedValue({ data: [row('aurora', 0), row('frost', 150), row('royal', 300, true)], error: null });
    expect(await getPhotoFrames()).toEqual([
      { slug: 'aurora', name: 'AURORA', coinCost: 0, owned: true },
      { slug: 'frost', name: 'FROST', coinCost: 150, owned: false },
      { slug: 'royal', name: 'ROYAL', coinCost: 300, owned: true },
    ]);
    expect(from).toHaveBeenCalledWith('avatar_frames');
    expect(order).toHaveBeenCalledWith('sort_order');
  });

  it.each(FAILURES)('is null when %s', async (_, breakIt) => {
    breakIt(order);
    expect(await getPhotoFrames()).toBeNull();
  });
});

describe('saveProfileLook', () => {
  it.each<[LookChanges, Record<string, string>]>([
    [{ trailColor: '#7BDFC2' }, { p_trail_color: '#7BDFC2' }],
    [{ hexSkin: 'solid' }, { p_hex_skin: 'solid' }],
    [{ banner: 'dawn' }, { p_banner: 'dawn' }],
    [{ heroId: 'hero-1' }, { p_hero_id: 'hero-1' }],
    [{ frame: 'none' }, { p_frame: 'none' }],
    [{ banner: 'plain', heroId: 'hero-1' }, { p_banner: 'plain', p_hero_id: 'hero-1' }],
    [{}, {}],
  ])('sends only what changed: %j', async (changes, params) => {
    serverAnswers({ success: true });
    expect(await saveProfileLook(changes)).toEqual({ success: true });
    expect(rpc.mock.calls[0][0]).toBe('save_profile_look');
    expect(sentParams()).toEqual(params);
  });

  it('passes on why the server said no', async () => {
    serverAnswers({ success: false, reason: 'premium_only' });
    expect(await saveProfileLook({ hexSkin: 'gold' })).toEqual({ success: false, reason: 'premium_only' });
  });

  it.each(FAILURES)('fails when %s', async (_, breakIt) => {
    breakIt(rpc);
    expect(await saveProfileLook({ banner: 'dawn' })).toEqual({ success: false });
  });

  it('fails on an empty answer', async () => {
    serverAnswers(null);
    expect(await saveProfileLook({ banner: 'dawn' })).toEqual({ success: false });
  });
});

describe('setMyShowcase', () => {
  const items: ShowcaseRef[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ kind: 'badge', id }));

  it('sends the first four at most', async () => {
    serverAnswers(items.slice(0, 4));
    expect(await setMyShowcase(items)).toEqual(items.slice(0, 4));
    expect(MAX_SHOWCASE_ITEMS).toBe(4);
    expect(rpc).toHaveBeenCalledWith('set_my_showcase', { p_items: items.slice(0, 4) });
  });

  it('sends only the kind and id of a full item', async () => {
    serverAnswers([]);
    await setMyShowcase([{ kind: 'hero', id: 'h', name: 'Mech', tier: 9 } as ShowcaseRef]);
    expect(rpc).toHaveBeenCalledWith('set_my_showcase', { p_items: [{ kind: 'hero', id: 'h' }] });
  });

  it('returns what the server kept, not what was sent', async () => {
    serverAnswers([items[1]]);
    expect(await setMyShowcase(items.slice(0, 2))).toEqual([items[1]]);
  });

  it('can be emptied, which is not a failure', async () => {
    serverAnswers([]);
    expect(await setMyShowcase([])).toEqual([]);
    expect(rpc).toHaveBeenCalledWith('set_my_showcase', { p_items: [] });
  });

  it.each(FAILURES)('is null when %s', async (_, breakIt) => {
    breakIt(rpc);
    expect(await setMyShowcase(items)).toBeNull();
  });
});

describe('titles', () => {
  it('returns every title with its progress', async () => {
    const titles = [{ slug: 'pathfinder', goal: 10, progress: 4, earned: false, is_new: false }];
    serverAnswers(titles);
    expect(await getMyTitles()).toEqual(titles);
    expect(rpc).toHaveBeenCalledWith('get_my_titles');
  });

  it('puts a title on, and takes it off with null', async () => {
    serverAnswers(true);
    expect(await setMyTitle('pathfinder')).toBe(true);
    expect(rpc).toHaveBeenLastCalledWith('set_my_title', { p_slug: 'pathfinder' });
    expect(await setMyTitle(null)).toBe(true);
    expect(rpc).toHaveBeenLastCalledWith('set_my_title', { p_slug: null });
  });

  it.each([[false], [null]])('was not put on when the server says %j', async (answer) => {
    serverAnswers(answer);
    expect(await setMyTitle('zone_legend')).toBe(false);
  });

  it.each(FAILURES)('fail when %s', async (_, breakIt) => {
    breakIt(rpc);
    expect(await getMyTitles()).toBeNull();
    expect(await setMyTitle('pathfinder')).toBe(false);
  });
});

describe('buyFrame', () => {
  it('asks for the frame and passes on the answer', async () => {
    serverAnswers({ success: false, reason: 'premium_only' });
    expect(await buyFrame('royal')).toEqual({ success: false, reason: 'premium_only' });
    expect(rpc).toHaveBeenCalledWith('buy_frame', { p_frame: 'royal' });
  });
});

describe('buyBanner', () => {
  it.each([
    [{ success: true, coins: 88 }],
    [{ success: false, reason: 'not_enough_coins', cost: 100 }],
    [{ success: false, reason: 'already_owned' }],
  ])('passes on the answer of the server: %j', async (answer) => {
    serverAnswers(answer);
    expect(await buyBanner('dawn')).toEqual(answer);
    expect(rpc).toHaveBeenCalledWith('buy_banner', { p_theme: 'dawn' });
  });

  it.each(FAILURES)('never says it was bought when %s', async (_, breakIt) => {
    breakIt(rpc);
    expect(await buyBanner('dawn')).toEqual({ success: false });
  });

  it('never says it was bought on an empty answer', async () => {
    serverAnswers(null);
    expect(await buyBanner('dawn')).toEqual({ success: false });
  });
});
