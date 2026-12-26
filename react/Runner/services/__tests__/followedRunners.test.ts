type Followed = typeof import('../followedRunners');

let mockSignIn: (userId: string | null) => void;
const mockRange = jest.fn();
jest.mock('../supabase', () => {
  const query = { select: () => query, eq: () => query, order: () => query, range: () => mockRange() };
  return {
    supabase: { from: () => query },
    watchSignedInUser: (onUser: typeof mockSignIn) => {
      mockSignIn = onUser;
    },
  };
});

let followed: Followed;
const settle = () => new Promise((resolve) => setImmediate(resolve));
const follows = (...ids: string[]) => ({ data: ids.map((following_id) => ({ following_id })), error: null });

beforeEach(() => {
  mockRange.mockReset().mockResolvedValue(follows('maja'));
  jest.isolateModules(() => {
    followed = jest.requireActual('../followedRunners');
  });
  followed.subscribeToFollowedRunners(jest.fn());
});

it('knows whom the runner follows, and nobody else', async () => {
  mockSignIn('me');
  await settle();
  expect(['me', 'maja', 'jan'].map(followed.isFollowedOrMe)).toEqual([true, true, false]);
});

it('changes at once after following and unfollowing', async () => {
  mockSignIn('me');
  await settle();
  followed.rememberFollowing('jan', true);
  followed.rememberFollowing('maja', false);
  expect(['maja', 'jan'].map(followed.isFollowedOrMe)).toEqual([false, true]);
});

it('does not use an answer from before a change', async () => {
  let answer = (_: unknown) => {};
  mockRange.mockReturnValueOnce(new Promise((resolve) => (answer = resolve))).mockResolvedValue(follows());
  mockSignIn('me');
  followed.rememberFollowing('maja', false);
  answer(follows('maja'));
  await settle();
  expect(followed.isFollowedOrMe('maja')).toBe(false);
});

it('tries again after it could not load', async () => {
  mockRange.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
  mockSignIn('me');
  await settle();
  expect(followed.isFollowedOrMe('maja')).toBe(false);
  await followed.refreshFollowedRunners();
  expect(followed.isFollowedOrMe('maja')).toBe(true);
});

it('forgets the list when someone else signs in', async () => {
  mockSignIn('me');
  await settle();
  mockRange.mockResolvedValue(follows());
  mockSignIn('other');
  expect(['me', 'maja'].map(followed.isFollowedOrMe)).toEqual([false, false]);
});
