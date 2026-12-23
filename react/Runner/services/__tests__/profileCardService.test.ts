import AsyncStorage from '@react-native-async-storage/async-storage';

import { getCurrentUser } from '../authService';
import {
  cacheMyCard,
  getCachedMyCard,
  getMonthReview,
  getMyProfileCard,
  getMyRunHeat,
  getProfileCard,
  getRivalry,
  type ProfileCard,
} from '../profileCardService';
import { supabase } from '../supabase';

jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn() } }));
jest.mock('../authService', () => ({ getCurrentUser: jest.fn() }));

const rpc = supabase.rpc as unknown as jest.Mock;
const signedInUser = getCurrentUser as unknown as jest.Mock;

const TODAY = '2026-12-23';
const card = (changes: Partial<ProfileCard> = {}) => ({ id: 'me', username: 'runner', tiles: 7, ...changes }) as ProfileCard;

const serverAnswers = (data: unknown) => rpc.mockResolvedValue({ data, error: null });
const serverRefuses = () => rpc.mockResolvedValue({ data: null, error: { message: 'Network request failed' } });
const connectionBreaks = () => rpc.mockRejectedValue(new Error('offline'));

const FAILURES: [string, () => void][] = [
  ['the server answers with an error', serverRefuses],
  ['the call itself breaks', connectionBreaks],
];

beforeEach(async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  rpc.mockReset();
  signedInUser.mockReset().mockResolvedValue({ id: 'me' });
  await AsyncStorage.clear();
});

afterEach(() => jest.restoreAllMocks());

describe('getProfileCard', () => {
  it("asks for the runner's card with the date on this phone", async () => {
    serverAnswers(card({ id: 'someone' }));
    expect(await getProfileCard('someone', TODAY)).toEqual({ success: true, card: card({ id: 'someone' }) });
    expect(rpc).toHaveBeenCalledWith('get_profile_card', { p_user_id: 'someone', p_today: TODAY });
  });

  it('succeeds without a card when either side blocked the other', async () => {
    serverAnswers(null);
    expect(await getProfileCard('blocked', TODAY)).toEqual({ success: true, card: null });
  });

  it.each(FAILURES)('fails when %s, so it never looks like a block', async (_, breakIt) => {
    breakIt();
    expect(await getProfileCard('someone', TODAY)).toEqual({ success: false });
  });
});

describe('the own card', () => {
  it('is asked for with the id and the date on the phone', async () => {
    serverAnswers(card());
    expect(await getMyProfileCard(TODAY)).toEqual(card());
    expect(rpc).toHaveBeenCalledWith('get_profile_card', { p_user_id: 'me', p_today: TODAY });
  });

  it("doesn't replace the phone's copy by itself, because it may be older than a change on the screen", async () => {
    cacheMyCard(card({ tiles: 3 }));
    serverAnswers(card());
    await getMyProfileCard(TODAY);
    expect(await getCachedMyCard()).toEqual(card({ tiles: 3 }));
  });

  it.each(FAILURES)('stays as it was when %s', async (_, breakIt) => {
    cacheMyCard(card({ tiles: 3 }));
    breakIt();
    expect(await getMyProfileCard(TODAY)).toBeNull();
    expect(await getCachedMyCard()).toEqual(card({ tiles: 3 }));
  });

  it('is not replaced by an empty answer', async () => {
    cacheMyCard(card({ tiles: 3 }));
    serverAnswers(null);
    expect(await getMyProfileCard(TODAY)).toBeNull();
    expect(await getCachedMyCard()).toEqual(card({ tiles: 3 }));
  });

  it('is not asked for while signed out', async () => {
    signedInUser.mockResolvedValue(null);
    expect(await getMyProfileCard(TODAY)).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("does not keep another runner's card", async () => {
    serverAnswers(card({ id: 'someone' }));
    await getProfileCard('someone', TODAY);
    expect(await getCachedMyCard()).toBeNull();
  });
});

describe('getMyRunHeat', () => {
  it('returns the tiles as the server sorted them', async () => {
    serverAnswers([[5, 6, 9], [5, 7, 2]]);
    expect(await getMyRunHeat()).toEqual([[5, 6, 9], [5, 7, 2]]);
    expect(rpc.mock.calls[0][0]).toBe('get_my_run_heat');
  });

  it.each([[[]], [null]])('is an empty list for a runner without routes (server says %j)', async (answer) => {
    serverAnswers(answer);
    expect(await getMyRunHeat()).toEqual([]);
  });

  it.each(FAILURES)('is null when %s, so it never looks like "no runs yet"', async (_, breakIt) => {
    breakIt();
    expect(await getMyRunHeat()).toBeNull();
  });
});

describe('getRivalry and getMonthReview', () => {
  const rivalry = { me: { tiles: 1 }, them: { tiles: 2 }, i_took: 3, they_took: 0 };
  const review = { month: '2026-11-01', runs: 4, best_run: null, rival: null };

  it('pass on what the server says', async () => {
    serverAnswers(rivalry);
    expect(await getRivalry('someone', TODAY)).toEqual(rivalry);
    expect(rpc).toHaveBeenLastCalledWith('get_rivalry', { p_user_id: 'someone', p_today: TODAY });

    serverAnswers(review);
    expect(await getMonthReview('2026-11-15')).toEqual(review);
    expect(rpc).toHaveBeenLastCalledWith('get_month_review', { p_month: '2026-11-15' });
  });

  it('has no rivalry with someone who is blocked', async () => {
    serverAnswers(null);
    expect(await getRivalry('blocked', TODAY)).toBeNull();
  });

  it.each(FAILURES)('are null when %s', async (_, breakIt) => {
    breakIt();
    expect(await getRivalry('someone', TODAY)).toBeNull();
    expect(await getMonthReview(TODAY)).toBeNull();
  });
});
