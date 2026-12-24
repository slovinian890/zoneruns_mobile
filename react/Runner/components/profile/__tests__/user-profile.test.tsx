import { Alert, ScrollView, type AlertButton } from 'react-native';

import UserProfileScreen from '@/app/user-profile';
import { getCurrentUser } from '@/services/authService';
import { hasBlocked, unblockUser } from '@/services/moderationService';
import { getProfileCard, getRivalry, type ProfileCard } from '@/services/profileCardService';
import { followUser, unfollowUser } from '@/services/socialService';
import { showError } from '@/services/toast';

const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;

const mockOpenOnMap = jest.fn();
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: mockPush }),
  useLocalSearchParams: () => ({ userId: 'luka' }),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 50, bottom: 20, left: 0, right: 0 }) }));
jest.mock('@/services/authService', () => ({ getCurrentUser: jest.fn() }));
jest.mock('@/services/moderationService', () => ({ hasBlocked: jest.fn(), unblockUser: jest.fn(), REPORT_REASONS: [] }));
jest.mock('@/services/profileCardService', () => ({ getProfileCard: jest.fn(), getRivalry: jest.fn() }));
jest.mock('@/services/socialService', () => ({ followUser: jest.fn(), unfollowUser: jest.fn() }));
jest.mock('@/services/toast', () => ({ showError: jest.fn() }));
jest.mock('@/components/profile/map-spot', () => ({ useOpenTerritoryOnMap: () => mockOpenOnMap }));
// Only drawing, and the icon fonts don't load in Jest.
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null, getAchievementIconName: (icon: string) => icon }));
jest.mock('@/components/heroes/profile-hero', () => ({ ProfileHero: () => null, PROFILE_HERO_SIZE: 190 }));
jest.mock('@/components/profile/tile-banner', () => ({ TileBanner: () => null }));

const luka: ProfileCard = {
  id: 'luka',
  username: 'luka',
  display_name: 'Luka',
  bio: null,
  location: 'Kranj',
  avatar_url: null,
  trail_color: null,
  is_premium: false,
  frame: null,
  hex_skin: 'solid',
  banner_theme: 'plain',
  title: null,
  hero: null,
  followers: 91,
  following: 70,
  is_following: false,
  tiles: 1,
  month_km: 71,
  streak: 3,
  cells: [[10, 5, 1]],
  bests: { longest_run: null, best_pace: null, most_tiles: null, longest_streak: 0 },
  showcase: [],
  badges: [],
};
const numbers = { tiles: 1, month_km: 2, streak: 3, longest_streak: 4 };

const mockCard = jest.mocked(getProfileCard);
const mockFollow = jest.mocked(followUser);
const mockUnfollow = jest.mocked(unfollowUser);
let alert: jest.SpyInstance;

async function open(): Promise<ReactTestRenderer> {
  let screen!: ReactTestRenderer;
  await act(async () => {
    screen = create(<UserProfileScreen />);
  });
  return screen;
}

const textOf = (screen: ReactTestRenderer) => JSON.stringify(screen.toJSON());
const buttons = (screen: ReactTestRenderer, label: string) =>
  screen.root.findAll(
    (node: { props: Record<string, unknown> }) =>
      node.props.accessibilityLabel === label && typeof node.props.onPress === 'function',
  );
const press = (screen: ReactTestRenderer, label: string) => act(async () => buttons(screen, label)[0].props.onPress());
const pressInAlert = (text: string) =>
  act(async () => (alert.mock.lastCall![2] as AlertButton[]).find((button) => button.text === text)!.onPress!());

beforeEach(() => {
  jest.clearAllMocks();
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.mocked(getCurrentUser).mockResolvedValue({ id: 'me' } as Awaited<ReturnType<typeof getCurrentUser>>);
  jest.mocked(getRivalry).mockResolvedValue({ me: numbers, them: numbers, i_took: 0, they_took: 0 });
  jest.mocked(hasBlocked).mockResolvedValue(false);
  mockCard.mockResolvedValue({ success: true, card: luka });
  mockFollow.mockResolvedValue({ success: true });
  mockUnfollow.mockResolvedValue({ success: true });
});

describe('following', () => {
  it('shows at once, before the server answers', async () => {
    let answer!: (result: { success: boolean }) => void;
    mockFollow.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    const screen = await open();
    await press(screen, 'Follow Luka');

    expect(buttons(screen, 'Following Luka. Unfollow').length).toBeGreaterThan(0);
    expect(textOf(screen)).toContain('92 followers');

    // A second tap while it's being saved must not undo it.
    await press(screen, 'Following Luka. Unfollow');
    expect(alert).not.toHaveBeenCalled();
    await act(async () => answer({ success: true }));
    expect(textOf(screen)).toContain('92 followers');
  });

  it('goes back when the server refuses', async () => {
    mockFollow.mockResolvedValue({ success: false, error: 'No' });
    const screen = await open();
    await press(screen, 'Follow Luka');

    expect(buttons(screen, 'Follow Luka').length).toBeGreaterThan(0);
    expect(textOf(screen)).toContain('91 followers');
    expect(showError).toHaveBeenCalledWith('You don’t follow them yet', 'No');
  });

  it('asks before unfollowing', async () => {
    mockCard.mockResolvedValue({ success: true, card: { ...luka, is_following: true } });
    const screen = await open();
    await press(screen, 'Following Luka. Unfollow');
    expect(mockUnfollow).not.toHaveBeenCalled();

    await pressInAlert('Unfollow');
    expect(mockUnfollow).toHaveBeenCalledWith('luka');
    expect(textOf(screen)).toContain('90 followers');
  });
});

describe('what is shown', () => {
  it('compares me with another runner and opens their territory', async () => {
    const screen = await open();
    expect(textOf(screen)).toContain('Between you');
    const mapButton = screen.root.findAll(
      (node: { props: Record<string, unknown> }) => node.props.label === 'Show on the map',
    )[0];
    await act(async () => mapButton.props.onPress());
    expect(mockOpenOnMap).toHaveBeenCalledWith(luka.cells);
  });

  it('has no map button without tiles and no comparison when it could not be loaded', async () => {
    mockCard.mockResolvedValue({ success: true, card: { ...luka, tiles: 0, cells: [] } });
    jest.mocked(getRivalry).mockResolvedValue(null);
    const screen = await open();
    expect(textOf(screen)).not.toContain('Show on the map');
    expect(textOf(screen)).not.toContain('Between you');
  });

  it('keeps back and the menu within reach once the banner has scrolled away', async () => {
    const screen = await open();
    const before = [buttons(screen, 'Go back').length, buttons(screen, 'Report or block').length];
    const scrollTo = (y: number) =>
      act(async () => screen.root.findByType(ScrollView).props.onScroll({ nativeEvent: { contentOffset: { x: 0, y } } }));
    await scrollTo(400);
    expect(buttons(screen, 'Go back').length).toBeGreaterThan(before[0]);
    expect(buttons(screen, 'Report or block').length).toBeGreaterThan(before[1]);
    await scrollTo(0);
    expect([buttons(screen, 'Go back').length, buttons(screen, 'Report or block').length]).toEqual(before);
  });

  it('leaves out everything social on my own profile', async () => {
    jest.mocked(getCurrentUser).mockResolvedValue({ id: 'luka' } as Awaited<ReturnType<typeof getCurrentUser>>);
    const screen = await open();
    for (const label of ['Follow Luka', 'Message Luka', 'Report or block']) expect(buttons(screen, label)).toHaveLength(0);
    expect(textOf(screen)).not.toContain('Between you');
  });
});

describe('when there is no profile to show', () => {
  it('lets me unblock a runner I blocked, then shows the profile', async () => {
    mockCard.mockResolvedValue({ success: true, card: null });
    jest.mocked(hasBlocked).mockResolvedValue(true);
    jest.mocked(unblockUser).mockResolvedValue({ success: true });
    const screen = await open();
    expect(textOf(screen)).toContain('You blocked this runner');

    mockCard.mockResolvedValue({ success: true, card: luka });
    await press(screen, 'Unblock');
    expect(textOf(screen)).toContain('@luka · Kranj');
  });

  it('does not say that they blocked me', async () => {
    mockCard.mockResolvedValue({ success: true, card: null });
    expect(textOf(await open())).toContain("This profile isn't available.");
  });

  it('can be tried again after an error', async () => {
    mockCard.mockResolvedValue({ success: false });
    const screen = await open();
    expect(textOf(screen)).toContain("Couldn't load this profile");

    mockCard.mockResolvedValue({ success: true, card: luka });
    await press(screen, 'Try again');
    expect(textOf(screen)).toContain('@luka · Kranj');
  });
});
