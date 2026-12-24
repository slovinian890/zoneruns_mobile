import ProfileScreen from '@/app/(tabs)/profile';
import { useMyProfile } from '@/hooks/use-my-profile';
import type { ProfileCard } from '@/services/profileCardService';
import { setMyShowcase, type RunnerTitle } from '@/services/profileLookService';
import { updateProfile } from '@/services/profileService';
import type { RunSummary } from '@/services/runProgress';
import { updateWeeklyGoal } from '@/services/statsService';
import { showError } from '@/services/toast';
import type { UserStats } from '@/services/supabase';

import { MyProfile } from '../my-profile';

// Comes with jest-expo, which doesn't bring its types along.
const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;
type Node = ReactTestRenderer['root'];

const mockRouter = { push: jest.fn(), navigate: jest.fn(), replace: jest.fn(), back: jest.fn() };
const mockShowOnMap = jest.fn();

jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useFocusEffect: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 50, bottom: 20, left: 0, right: 0 }) }));

// Pictures, the map and other apps: too heavy here, and not what this page decides.
jest.mock('@/components/heroes/profile-hero', () => ({ ProfileHero: () => null, PROFILE_HERO_SIZE: 120 }));
jest.mock('@/components/profile/tile-banner', () => ({ TileBanner: () => null }));
jest.mock('@/components/profile/map-spot', () => ({ useOpenTerritoryOnMap: () => mockShowOnMap }));
jest.mock('@/components/profile/share-profile-sheet', () => ({ ShareProfileSheet: () => null }));
jest.mock('@/components/ui/island-melt', () => ({
  IslandMelt: () => null,
  meltRange: () => ({ liftOff: 100, end: 200 }),
  useDropPress: () => ({ pressed: { get: () => 0 }, onPressIn: jest.fn(), onPressOut: jest.fn() }),
}));
jest.mock('@/hooks/use-island-target', () => ({ useIslandTarget: () => ({ centerX: 0, centerY: 0 }) }));
jest.mock('@/components/post-run-modal', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/ambient-background', () => ({ useAmbientVariant: jest.fn() }));
jest.mock('@/components/badge-icon', () => ({ BadgeIcon: () => null, tierForRunnerRank: () => 'gold' }));
jest.mock('@/components/hero-sprite', () => ({ HeroSprite: () => null }));
jest.mock('@/components/ui/avatar', () => ({ Avatar: () => null }));
jest.mock('@/components/ui/floating-tab-bar', () => ({ TAB_BAR_HEIGHT: 60 }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null, getAchievementIconName: () => 'star.fill' }));
jest.mock('@/components/ui/drag-dismiss-sheet', () => ({
  DragDismissSheet: ({ visible, header, children }: { visible: boolean; header: unknown; children: unknown }) =>
    visible ? jest.requireActual('react').createElement('Sheet', null, header, children) : null,
}));

jest.mock('@/hooks/use-my-group', () => ({
  useMyGroup: () => ({ groups: { group: { id: 'g1', name: 'Owls', color: '#fff', tiles: 813, weekPlace: 2, newMessages: 0 }, count: 1 } }),
}));
jest.mock('@/hooks/use-my-rank', () => ({ useMyRank: () => 4 }));
jest.mock('@/hooks/use-run-cards', () => ({ useRunCards: () => ({ cards: {}, forget: jest.fn() }) }));
jest.mock('@/services/toast', () => ({ showError: jest.fn(), getToast: () => null, subscribeToToasts: () => () => {} }));
jest.mock('@/hooks/use-my-profile', () => ({ useMyProfile: jest.fn() }));
jest.mock('@/hooks/use-avatar-picker', () => ({ useAvatarPicker: () => ({ uploading: false, choose: jest.fn() }) }));
jest.mock('@/hooks/use-watch-runs', () => ({
  useWatchRuns: () => ({ enabled: false, busy: false, lastChecked: null, queue: [], isReviewing: false, review: { total: 0, handled: 0 } }),
}));
jest.mock('@/services/authService', () => ({ getCurrentUser: jest.fn() }));
jest.mock('@/services/spotifyService', () => ({ isSpotifyConnected: jest.fn() }));
jest.mock('@/services/haptics', () => ({
  selectionAsync: jest.fn(),
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: {},
  NotificationFeedbackType: {},
}));
jest.mock('@/services/profileService', () => ({ updateProfile: jest.fn() }));
jest.mock('@/services/profileLookService', () => ({ MAX_SHOWCASE_ITEMS: 4, setMyShowcase: jest.fn() }));
jest.mock('@/services/statsService', () => ({
  getAllAchievements: jest.fn(async () => ({ success: true, achievements: [] })),
  getAchievementProgress: jest.fn(),
  updateWeeklyGoal: jest.fn(),
}));

const card = {
  id: 'me', username: 'ana', display_name: 'Ana K', bio: 'Early runs', location: 'Kranj', avatar_url: null,
  title: { slug: 'explorer', name: 'Explorer', color: '#ffffff' },
  hero: { id: 'h1', slug: 'angel', name: 'Angel', rarity: 'common', tier: 2 },
  followers: 12, following: 1, tiles: 340, cells: [[1, 1, 2]],
  bests: { longest_run: null, best_pace: null, most_tiles: null, longest_streak: 0 },
  showcase: [], badges: [],
} as unknown as ProfileCard;

const run: RunSummary = {
  id: 'run-1', title: 'Morning loop', run_date: '2026-12-22', run_time: '07:30:00', distance_km: 5, duration: '00:25:00',
};
const stats = { weekly_goal_km: 20, coins: 7 } as UserStats;
const makeTitle = (slug: string, is_new = false): RunnerTitle => ({
  slug, name: slug, requirement: 'Finish 10 runs', color: '#ffffff', goal: 10, progress: 10, earned: true, is_new,
});

type Props = React.ComponentProps<typeof MyProfile>;
const props: Props = {
  card, runs: [run], stats, heroes: [], titles: [makeTitle('Explorer'), makeTitle('Climber')], today: '2026-12-23',
  isLoading: false, newTitles: [], markTitlesSeen: jest.fn(), reload: jest.fn(async () => {}),
  changeCard: jest.fn(), changeGoal: jest.fn(), wearTitle: jest.fn(async () => true),
};

let page: ReactTestRenderer;
const show = (changes: Partial<Props> = {}) =>
  act(async () => {
    page = create(<MyProfile {...props} {...changes} />);
  });

const textOf = (node: Node | string): string =>
  typeof node === 'string' ? node : node.children.map((child: Node | string) => textOf(child)).join('');
const says = (text: string) => textOf(page.root).includes(text);
const openSheet = (): string | null => {
  const sheets = page.root.findAllByType('Sheet');
  return sheets.length > 0 ? textOf(sheets[0]) : null;
};

/** The innermost thing that takes touches and shows this text, or has it as its label. */
function touchable(name: string, within: Node = page.root): Node {
  const found = within.findAll(
    (node: Node) =>
      typeof node.props.onPress === 'function' &&
      (node.props.accessibilityLabel === name || (!node.props.accessibilityLabel && textOf(node).includes(name))),
  );
  if (found.length === 0) throw new Error(`Nothing to tap says "${name}"`);
  return found[found.length - 1];
}
const tap = (name: string, within?: Node) =>
  act(async () => {
    const target = touchable(name, within);
    if (target.props.disabled) throw new Error(`"${name}" is disabled`);
    target.props.onPress();
  });
const sheet = () => page.root.findByType('Sheet');

beforeEach(() => {
  jest.clearAllMocks();
});

describe('who it is', () => {
  it('shows the name, bio, title and numbers', async () => {
    await show();
    for (const text of ['Ana K', 'Explorer · Kranj', 'Early runs']) expect(says(text)).toBe(true);
    for (const label of ['12 followers', '1 following', '340 tiles']) {
      expect(page.root.findAllByProps({ accessibilityLabel: label }).length).toBeGreaterThan(0);
    }
  });

  it('leaves out what is not there, and says the @name instead of a title', async () => {
    await show({ card: { ...card, bio: null, title: null } });
    expect(says('@ana · Kranj')).toBe(true);
    expect(says('Early runs')).toBe(false);
  });

  it('opens the lists of people on the Social tab', async () => {
    await show();
    await tap('12 followers');
    expect(mockRouter.navigate).toHaveBeenLastCalledWith({ pathname: '/(tabs)/friends', params: { tab: 'followers' } });
    await tap('1 following');
    expect(mockRouter.navigate).toHaveBeenLastCalledWith({ pathname: '/(tabs)/friends', params: { tab: 'following' } });
  });

  it('shows the tiles on the map, when there are any', async () => {
    await show();
    await tap('340 tiles');
    expect(mockShowOnMap).toHaveBeenCalledWith(card.cells);

    await show({ card: { ...card, tiles: 0, cells: [] } });
    const [tiles] = page.root.findAllByProps({ accessibilityLabel: '0 tiles' });
    expect(tiles.props.disabled).toBe(true);
  });

  it('opens the heroes, also to choose the first one', async () => {
    await show();
    await tap('Hero: Angel, level 2. Open your heroes');
    expect(mockRouter.push).toHaveBeenLastCalledWith('/heroes');

    mockRouter.push.mockClear();
    await show({ card: { ...card, hero: null } });
    await tap('Choose a hero');
    expect(mockRouter.push).toHaveBeenCalledWith('/heroes');
  });
});

it('has the four shortcuts, each with its number', async () => {
  const heroes = [{ owned: true }, { owned: false }] as Props['heroes'];
  await show({ heroes });
  await tap('Heroes, 1/2');
  expect(mockRouter.push).toHaveBeenLastCalledWith('/heroes');
  await tap('Group, 2nd');
  expect(mockRouter.push).toHaveBeenLastCalledWith({ pathname: '/group-detail', params: { groupId: 'g1' } });
  await tap('Ranks, #4');
  expect(mockRouter.push).toHaveBeenLastCalledWith('/leaderboard');
  await tap('Store, 7 coins');
  expect(mockRouter.push).toHaveBeenLastCalledWith('/store');
});

it('says the goal and the streak once', async () => {
  await show();
  expect(textOf(page.root).split('km to your goal')).toHaveLength(2);
  expect(textOf(page.root).split('in a row')).toHaveLength(2);
});

describe.each([
  ['runs', { runs: null }],
  ['stats', { stats: null }],
])('without %s', (_part, missing) => {
  it('says nothing while loading', async () => {
    await show({ ...missing, isLoading: true });
    expect(says('to your goal')).toBe(false);
    expect(says('couldn’t be loaded')).toBe(false);
  });

  it('offers to try again after loading', async () => {
    await show(missing);
    expect(says('to your goal')).toBe(false);
    await tap('runs' in missing ? 'Your runs couldn’t be loaded' : 'Your stats couldn’t be loaded');
    expect(props.reload).toHaveBeenCalledTimes(1);
  });

  it('still shows the badges', async () => {
    await show(missing);
    await tap('Badges');
    expect(says('See all badges')).toBe(true);
  });
});

describe('new titles', () => {
  it('are announced, and seen once they are opened', async () => {
    await show({ newTitles: [makeTitle('Climber', true)] });
    await tap('New title: Climber');
    expect(props.markTitlesSeen).toHaveBeenCalledTimes(1);
    expect(openSheet()).toContain('Climber');
  });

  it('are counted when there are more', async () => {
    await show({ newTitles: [makeTitle('Climber', true), makeTitle('Explorer', true)] });
    expect(says('2 new titles')).toBe(true);
  });

  it('are not announced when there are none', async () => {
    await show();
    expect(says('new title')).toBe(false);
    expect(says('New title')).toBe(false);
  });
});

describe('tabs', () => {
  it('each show their own cards', async () => {
    await show();
    const seen = () => ['Last 12 weeks', 'See all runs', 'See all badges'].filter(says);
    expect(seen()).toEqual(['Last 12 weeks']);
    await tap('Runs');
    expect(seen()).toEqual(['See all runs']);
    await tap('Badges');
    expect(seen()).toEqual(['See all badges']);
  });

  it('lead to one run and to all of them', async () => {
    await show();
    await tap('Runs');
    await tap('Morning loop, Yesterday, 7:30, 5 km, 25:00 · 5:00 /km, Not competitive');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/replay', params: { runId: 'run-1' } });
    await tap('See all runs');
    expect(mockRouter.push).toHaveBeenLastCalledWith('/runs');
  });
});

describe('sheets', () => {
  it('shows the edited texts and closes after saving', async () => {
    jest.mocked(updateProfile).mockResolvedValue({ success: true });
    await show();
    await tap('Edit profile');
    await tap('Save', sheet());
    const texts = { display_name: 'Ana K', username: 'ana', bio: 'Early runs', location: 'Kranj' };
    expect(props.changeCard).toHaveBeenCalledWith(texts);
    expect(openSheet()).toBeNull();
  });

  it('keeps the edit sheet open when saving fails', async () => {
    jest.mocked(updateProfile).mockResolvedValue({ success: false, error: 'offline' });
    await show();
    await tap('Edit profile');
    await tap('Save', sheet());
    expect(props.changeCard).not.toHaveBeenCalled();
    expect(openSheet()).toContain('Edit profile');
  });

  it('loads again after the showcase was saved', async () => {
    jest.mocked(setMyShowcase).mockResolvedValue([]);
    await show();
    await tap('Edit showcase');
    await tap('Save', sheet());
    expect(props.reload).toHaveBeenCalledTimes(1);
    expect(openSheet()).toBeNull();
  });

  it('keeps the showcase popup open until the new showcase is there', async () => {
    let finishReload!: () => void;
    jest.mocked(setMyShowcase).mockResolvedValue([]);
    jest.mocked(props.reload).mockReturnValueOnce(new Promise((resolve) => { finishReload = resolve; }));
    await show();
    await tap('Edit showcase');
    await tap('Save', sheet());
    expect(openSheet()).toContain('Showcase');
    await act(async () => finishReload());
    expect(openSheet()).toBeNull();
  });

  it('passes on a new weekly goal', async () => {
    jest.mocked(updateWeeklyGoal).mockResolvedValue({ success: true });
    await show();
    await tap('km to your goal');
    await tap('One kilometre more', sheet());
    await tap('Save', sheet());
    expect(props.changeGoal).toHaveBeenCalledWith(21);
    expect(openSheet()).toBeNull();
  });

  it('wears a title, and says when that failed', async () => {
    await show();
    await tap('Title: Explorer');
    await tap('Climber. Finish 10 runs. Earned', sheet());
    expect(props.wearTitle).toHaveBeenCalledWith(props.titles[1]);
    expect(showError).not.toHaveBeenCalled();

    jest.mocked(props.wearTitle).mockResolvedValueOnce(false);
    await tap('Climber. Finish 10 runs. Earned', sheet());
    expect(jest.mocked(showError).mock.calls[0][0]).toBe('Title not saved');
  });
});

it('leaves the next popup open when the one before it finishes saving late', async () => {
  let finishSaving!: (result: { success: boolean }) => void;
  jest.mocked(updateWeeklyGoal).mockReturnValueOnce(
    new Promise((resolve) => {
      finishSaving = resolve;
    }),
  );
  await show();
  await tap('km to your goal');
  await tap('Save', sheet());
  await tap('Edit profile');
  await act(async () => finishSaving({ success: true }));
  expect(props.changeGoal).toHaveBeenCalledTimes(1);
  expect(openSheet()).toContain('Edit profile');
});

it('says so when only the stats are missing', async () => {
  await show({ stats: null });
  expect(says('Your stats couldn’t be loaded')).toBe(true);
});

describe('the Profile screen', () => {
  const open = (changes: Partial<ReturnType<typeof useMyProfile>>) =>
    act(async () => {
      jest.mocked(useMyProfile).mockReturnValue({ ...props, ...changes });
      page = create(<ProfileScreen />);
    });

  it('shows grey shapes while there is nothing to show yet', async () => {
    await open({ card: null, isLoading: true });
    expect(page.root.findAllByProps({ accessibilityLabel: 'Loading' }).length).toBeGreaterThan(0);
    expect(says('couldn’t be loaded')).toBe(false);
  });

  it('offers to try again when nothing could be loaded', async () => {
    await open({ card: null, isLoading: false });
    expect(says('Your profile couldn’t be loaded')).toBe(true);
    await tap('Try again');
    expect(props.reload).toHaveBeenCalledTimes(1);
  });

  it('shows the page as soon as there is a card, also while loading', async () => {
    await open({ isLoading: true });
    expect(says('Ana K')).toBe(true);
  });
});
