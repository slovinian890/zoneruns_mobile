import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getCurrentUser } from '@/services/authService';
import { getMyHeroes } from '@/services/heroesService';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import { cacheMyCard, getCachedMyCard, type ProfileCard } from '@/services/profileCardService';
import { getMyTitles, setMyTitle, type RunnerTitle } from '@/services/profileLookService';
import type { RunSummary } from '@/services/runProgress';
import { getMyRunSummaries } from '@/services/runsService';
import { getCurrentUserStats } from '@/services/statsService';
import { supabase, type MyHero, type UserStats } from '@/services/supabase';
import { getTrailColor } from '@/services/trailColorService';

import { useMyProfile } from '../use-my-profile';

// Comes with jest-expo, which doesn't bring its types along.
const { act, create } = jest.requireActual('react-test-renderer');

// What the phone remembers is the real code, on AsyncStorage's own mock. Only the server is made up.
jest.mock('@/services/authService', () => ({ getCurrentUser: jest.fn() }));
jest.mock('@/services/supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('@/services/heroesService', () => ({ getMyHeroes: jest.fn() }));
jest.mock('@/services/profileLookService', () => ({ getMyTitles: jest.fn(), setMyTitle: jest.fn() }));
jest.mock('@/services/statsService', () => ({ getCurrentUserStats: jest.fn() }));
let mockToday = '2026-12-23';
jest.mock('@/services/runsService', () => ({ getMyRunSummaries: jest.fn(), localDateYmd: () => mockToday }));

let mockFocus: () => void;
jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => {
    mockFocus = effect;
    jest.requireActual('react').useEffect(effect, [effect]);
  },
}));

const card = (bio: string, more: Partial<ProfileCard> = {}) =>
  ({ id: 'me', username: 'ana', bio, title: null, trail_color: null, ...more }) as ProfileCard;
const run = (id: string) => ({ id, run_date: '2026-12-23', distance_km: 5 }) as RunSummary;
const stats = (total_runs: number, weekly_goal_km = 20) => ({ total_runs, weekly_goal_km }) as UserStats;
const hero = (id: string) => ({ hero_id: id }) as MyHero;
const title = (slug: string, is_new = false) =>
  ({ slug, name: slug, color: '#ffffff', earned: true, is_new }) as RunnerTitle;
const worn = (slug: string) => ({ slug, name: slug, color: '#ffffff' });

const rpc = supabase.rpc as unknown as jest.Mock;
const loadRuns = jest.mocked(getMyRunSummaries);
const loadStats = jest.mocked(getCurrentUserStats);
const loadHeroes = jest.mocked(getMyHeroes);
const loadTitles = jest.mocked(getMyTitles);
const saveTitle = jest.mocked(setMyTitle);

const cardAnswer = (data: ProfileCard | null) => ({ data, error: null });
const NO_CONNECTION = { data: null, error: { message: 'offline' } };

function goOffline() {
  rpc.mockResolvedValue(NO_CONNECTION);
  loadRuns.mockResolvedValue(null);
  loadStats.mockResolvedValue({ success: false });
  loadHeroes.mockResolvedValue([]);
  loadTitles.mockResolvedValue(null);
}

/** An answer that arrives when the test says so. */
function later<T>() {
  let arrive!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    arrive = resolve;
  });
  return { promise, arrive: (value: T) => act(async () => arrive(value)) };
}

let hook: ReturnType<typeof useMyProfile>;
function Probe() {
  const result = useMyProfile();
  jest.requireActual('react').useEffect(() => {
    hook = result;
  });
  return null;
}
const openScreen = () => act(async () => void create(<Probe />));
const comeBack = () => act(async () => mockFocus());

beforeEach(async () => {
  jest.clearAllMocks();
  mockToday = '2026-12-23';
  await AsyncStorage.clear();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.mocked(getCurrentUser).mockResolvedValue({ id: 'me' } as Awaited<ReturnType<typeof getCurrentUser>>);
  rpc.mockResolvedValue(cardAnswer(card('server')));
  loadRuns.mockResolvedValue([run('server')]);
  loadStats.mockResolvedValue({ success: true, stats: stats(10) });
  loadHeroes.mockResolvedValue([hero('server')]);
  loadTitles.mockResolvedValue([title('server')]);
  saveTitle.mockResolvedValue(true);
});

describe("the phone's copy", () => {
  it('is shown first, and the answer of the server after it', async () => {
    cacheMyCard(card('phone'));
    setCachedJSON('my_progress', { userId: 'me', runs: [run('phone')], stats: stats(9) });
    const answer = later<ReturnType<typeof cardAnswer>>();
    rpc.mockReturnValue(answer.promise);

    await openScreen();
    expect(hook).toMatchObject({ isLoading: true, card: { bio: 'phone' }, runs: [{ id: 'phone' }], stats: { total_runs: 9 } });

    await answer.arrive(cardAnswer(card('server')));
    expect(hook).toMatchObject({
      isLoading: false,
      card: { bio: 'server' },
      runs: [{ id: 'server' }],
      stats: { total_runs: 10 },
      heroes: [{ hero_id: 'server' }],
      titles: [{ slug: 'server' }],
    });
  });

  it('is renewed with what the server sent', async () => {
    await openScreen();
    expect(await getCachedMyCard()).toMatchObject({ bio: 'server' });
    expect(await getCachedJSON('my_progress')).toMatchObject({ userId: 'me', runs: [{ id: 'server' }], stats: { total_runs: 10 } });
  });

  it("never shows another account's runs and stats", async () => {
    goOffline();
    setCachedJSON('my_progress', { userId: 'someone-else', runs: [run('theirs')], stats: stats(99) });
    await openScreen();
    expect(hook).toMatchObject({ runs: null, stats: null });
  });

  it("never shows another account's card", async () => {
    goOffline();
    cacheMyCard(card('theirs', { id: 'someone-else' }));
    await openScreen();
    expect(hook.card).toBeNull();
  });
});

describe('when something fails', () => {
  const FAILURES: [string, () => void, object][] = [
    ['card', () => rpc.mockResolvedValue(NO_CONNECTION), { card: { bio: 'server' } }],
    ['runs', () => loadRuns.mockResolvedValue(null), { runs: [{ id: 'server' }] }],
    ['stats', () => loadStats.mockResolvedValue({ success: false }), { stats: { total_runs: 10 } }],
    ['heroes', () => loadHeroes.mockResolvedValue([]), { heroes: [{ hero_id: 'server' }] }],
    ['titles', () => loadTitles.mockResolvedValue(null), { titles: [{ slug: 'server' }] }],
  ];

  it.each(FAILURES)('keeps the %s there were, and updates the rest', async (_part, fail, kept) => {
    await openScreen();
    rpc.mockResolvedValue(cardAnswer(card('new')));
    loadRuns.mockResolvedValue([run('new')]);
    loadStats.mockResolvedValue({ success: true, stats: stats(11) });
    loadHeroes.mockResolvedValue([hero('new')]);
    loadTitles.mockResolvedValue([title('new')]);
    fail();
    await comeBack();

    expect(hook).toMatchObject({
      isLoading: false,
      card: { bio: 'new' },
      runs: [{ id: 'new' }],
      stats: { total_runs: 11 },
      heroes: [{ hero_id: 'new' }],
      titles: [{ slug: 'new' }],
      ...kept,
    });
  });

  it('ends without a card when there is no copy either, and reload tries again', async () => {
    goOffline();
    await openScreen();
    expect(hook).toMatchObject({ card: null, isLoading: false });

    rpc.mockResolvedValue(cardAnswer(card('server')));
    await act(async () => hook.reload());
    expect(hook).toMatchObject({ card: { bio: 'server' }, isLoading: false });
  });
});

describe('answers that arrive late', () => {
  /** Leaves the screen with a card on it and a new load on its way. */
  async function openWithLoadOnItsWay() {
    await openScreen();
    const answer = later<ReturnType<typeof cardAnswer>>();
    rpc.mockReturnValue(answer.promise);
    loadRuns.mockResolvedValue([run('new')]);
    loadStats.mockResolvedValue({ success: true, stats: stats(11, 20) });
    await comeBack();
    return answer;
  }

  it("don't undo a change to the card, but still bring the runs and stats", async () => {
    const answer = await openWithLoadOnItsWay();
    await act(async () => hook.changeCard({ bio: 'changed' }));
    await answer.arrive(cardAnswer(card('server')));
    expect(hook).toMatchObject({ card: { bio: 'changed' }, runs: [{ id: 'new' }], stats: { total_runs: 11 } });
  });

  it("don't undo that change in the phone's copy", async () => {
    const answer = await openWithLoadOnItsWay();
    await act(async () => hook.changeCard({ bio: 'changed' }));
    await answer.arrive(cardAnswer(card('server')));
    expect(await getCachedMyCard()).toMatchObject({ bio: 'changed' });
  });

  it("don't undo a new weekly goal, but still bring the other stats", async () => {
    const answer = await openWithLoadOnItsWay();
    await act(async () => hook.changeGoal(35));
    await answer.arrive(cardAnswer(card('server')));
    expect(hook.stats).toMatchObject({ weekly_goal_km: 35, total_runs: 11 });
    expect(await getCachedJSON('my_progress')).toMatchObject({ stats: { weekly_goal_km: 35 } });
  });

  it('count only when they are the newest', async () => {
    const first = later<ReturnType<typeof cardAnswer>>();
    const second = later<ReturnType<typeof cardAnswer>>();
    rpc.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    await openScreen();
    await comeBack();

    await first.arrive(cardAnswer(card('first')));
    expect(hook).toMatchObject({ card: null, isLoading: true });
    await second.arrive(cardAnswer(card('second')));
    expect(hook).toMatchObject({ card: { bio: 'second' }, isLoading: false });
  });

  it("don't replace a newer one that was faster", async () => {
    const first = later<ReturnType<typeof cardAnswer>>();
    rpc.mockReturnValueOnce(first.promise).mockResolvedValueOnce(cardAnswer(card('second')));
    await openScreen();
    await comeBack();
    await first.arrive(cardAnswer(card('first')));
    expect(hook.card?.bio).toBe('second');
  });
});

describe('new titles', () => {
  it('wait until they are seen', async () => {
    loadTitles.mockResolvedValueOnce([title('old'), title('fresh', true)]);
    await openScreen();
    await comeBack();
    expect(hook.newTitles.map(({ slug }) => slug)).toEqual(['fresh']);
    await act(async () => hook.markTitlesSeen());
    expect(hook.newTitles).toEqual([]);
  });

  it('are kept from a load that was overtaken', async () => {
    const first = later<RunnerTitle[]>();
    loadTitles.mockReturnValueOnce(first.promise);
    await openScreen();
    await comeBack();
    await first.arrive([title('fresh', true)]);
    expect(hook.newTitles.map(({ slug }) => slug)).toEqual(['fresh']);
    expect(hook.titles.map(({ slug }) => slug)).toEqual(['server']);
  });
});

describe('wearing a title', () => {
  beforeEach(async () => {
    rpc.mockResolvedValue(cardAnswer(card('server', { title: worn('old') })));
    await openScreen();
  });

  it('shows it before it is saved', async () => {
    const saving = later<boolean>();
    saveTitle.mockReturnValue(saving.promise);
    let result!: Promise<boolean>;
    await act(async () => {
      result = hook.wearTitle(title('new'));
    });
    expect(hook.card?.title).toEqual(worn('new'));
    await saving.arrive(true);
    expect(await result).toBe(true);
    expect(saveTitle).toHaveBeenCalledWith('new');
    expect(hook.card?.title).toEqual(worn('new'));
  });

  it('takes it off', async () => {
    await act(async () => void hook.wearTitle(null));
    expect(saveTitle).toHaveBeenCalledWith(null);
    expect(hook.card?.title).toBeNull();
  });

  it('saves quick changes one after another, and only the last of those that waited', async () => {
    const saving = later<boolean>();
    saveTitle.mockReturnValueOnce(saving.promise);
    await act(async () => void hook.wearTitle(title('first')));
    await act(async () => void hook.wearTitle(title('second')));
    await act(async () => void hook.wearTitle(title('third')));
    expect(saveTitle.mock.calls).toEqual([['first']]);

    await saving.arrive(true);
    expect(saveTitle.mock.calls).toEqual([['first'], ['third']]);
    expect(hook.card?.title).toEqual(worn('third'));
  });

  it('goes back to the last saved one when a later change fails', async () => {
    const saving = later<boolean>();
    saveTitle.mockReturnValueOnce(saving.promise).mockResolvedValueOnce(false);
    await act(async () => void hook.wearTitle(title('first')));
    await act(async () => void hook.wearTitle(title('second')));
    await saving.arrive(true);
    expect(hook.card?.title).toEqual(worn('first'));
  });

  it('survives a load that began before it was saved', async () => {
    const saving = later<boolean>();
    saveTitle.mockReturnValueOnce(saving.promise);
    await act(async () => void hook.wearTitle(title('new')));
    await comeBack();
    await saving.arrive(true);
    expect(hook.card?.title).toEqual(worn('new'));
  });

  it('puts the old one back when saving fails', async () => {
    saveTitle.mockResolvedValue(false);
    let isSaved: boolean | undefined;
    await act(async () => {
      isSaved = await hook.wearTitle(title('new'));
    });
    expect(isSaved).toBe(false);
    expect(hook.card?.title).toEqual(worn('old'));
  });
});

it("keeps a change made while the phone's copy is still being read", async () => {
  type User = Awaited<ReturnType<typeof getCurrentUser>>;
  await openScreen();
  const user = later<User>();
  jest.mocked(getCurrentUser).mockReturnValue(user.promise);
  goOffline();
  await act(async () => mockFocus());
  await act(async () => hook.changeCard({ bio: 'new' }));
  await user.arrive({ id: 'me' } as User);
  expect(hook.card?.bio).toBe('new');
});

it('loads the card again when a new runner was just given their first hero', async () => {
  const starter = { id: 'h1', slug: 'angel', name: 'Angel', rarity: 'common', tier: 1 } as const;
  loadHeroes.mockResolvedValue([{ ...hero('h1'), owned: true, is_active: true }]);
  rpc.mockResolvedValueOnce(cardAnswer(card('server', { hero: null })));
  rpc.mockResolvedValue(cardAnswer(card('server', { hero: { ...starter } })));
  await openScreen();
  expect(hook.card?.hero).toEqual(starter);
  expect(rpc).toHaveBeenCalledTimes(2);
});

it('loads again when the app comes back on another day', async () => {
  const listen = jest.spyOn(AppState, 'addEventListener');
  await openScreen();
  const [, onChange] = listen.mock.calls[listen.mock.calls.length - 1];
  await act(async () => onChange('active'));
  expect(loadRuns).toHaveBeenCalledTimes(1);

  mockToday = '2026-12-24';
  await act(async () => onChange('active'));
  expect(loadRuns).toHaveBeenCalledTimes(2);
  expect(hook.today).toBe('2026-12-24');
});

it('changes only the goal', async () => {
  await openScreen();
  const before = hook;
  await act(async () => hook.changeGoal(35));
  expect(hook.stats).toEqual({ ...before.stats, weekly_goal_km: 35 });
  expect(hook.card).toBe(before.card);
  expect(hook.runs).toBe(before.runs);
});

it("saves the server's trail colour on the phone", async () => {
  rpc.mockResolvedValue(cardAnswer(card('server', { trail_color: '#E91E63' })));
  await openScreen();
  expect(await getTrailColor()).toBe('#E91E63');
});
