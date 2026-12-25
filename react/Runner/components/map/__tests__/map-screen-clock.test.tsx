import MapScreen from '@/app/(tabs)/map';
import type { HexCell } from '@/services/supabase';
import { getCurrentProfile } from '@/services/profileService';
import { getTileClocks, type TileClock } from '@/services/tileClocks';
import { fortifyHex } from '@/services/territoryService';
import { showError } from '@/services/toast';

const { act, create } = jest.requireActual('react-test-renderer');

const mockRouter = { push: jest.fn() };
const tile = (hexCol: number, userId: string, level = 4): HexCell => ({
  hexCol, hexRow: 0, userId, username: userId, trailColor: '#ff0000', hexSkin: null, level, maxLevel: 5,
  bountyTotal: 0, myBounty: 0, ownerGroupId: null, groupName: null, groupColor: null,
});
const mockTiles = { tiles: [tile(1, 'me'), tile(2, 'me', 1), tile(3, 'luka'), tile(4, 'luka', 1)], area: { minLat: 1, minLng: 2, maxLat: 3, maxLng: 4 }, view: { current: null }, showArea: jest.fn(), reload: jest.fn(async () => {}) };

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({}),
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('@react-navigation/native', () => ({ useIsFocused: () => true }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const chain: object = new Proxy({}, { get: () => () => chain });
  return { __esModule: true, default: { View }, FadeInUp: chain, FadeOutUp: chain, ReduceMotion: { System: 'system' } };
});
jest.mock('@/components/ambient-background', () => ({ useAmbientVariant: jest.fn() }));
jest.mock('@/components/bounty-amount-modal', () => () => null);
jest.mock('@/components/map/map-sheet', () => ({ MapSheet: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/map/tile-map', () => ({ TileMap: 'TileMap' }));
jest.mock('@/components/runner-look', () => ({ RunnerAvatar: () => null }));
jest.mock('@/components/ui/floating-tab-bar', () => ({ TAB_BAR_HEIGHT: 60 }));
jest.mock('@/components/ui/segmented-control', () => ({ SegmentedControl: () => null }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));
jest.mock('@/hooks/use-lands', () => ({ useLands: () => new Map() }));
jest.mock('@/hooks/use-map-tiles', () => ({ useMapTiles: () => mockTiles }));
jest.mock('@/services/authService', () => ({ getCurrentUser: jest.fn(async () => ({ id: 'me' })) }));
jest.mock('@/services/currentLocation', () => ({ getCurrentLocation: () => mockHere, subscribeToCurrentLocation: () => () => {} }));
jest.mock('@/services/groupsService', () => ({ getMyActiveGroup: jest.fn(async () => null) }));
jest.mock('@/services/haptics', () => ({ selectionAsync: jest.fn(), notificationAsync: jest.fn(), NotificationFeedbackType: {} }));
jest.mock('@/services/locationTask', () => ({ getCachedLocation: jest.fn(async () => null) }));
jest.mock('@/services/profileService', () => ({ getCachedIsPremium: jest.fn(async () => null), getCurrentProfile: jest.fn() }));
jest.mock('@/services/statsService', () => ({ getCachedCoins: jest.fn(async () => 500), getCurrentUserStats: jest.fn(async () => ({ stats: { coins: 500 } })) }));
jest.mock('@/services/supabase', () => ({ supabase: {} }));
jest.mock('@/services/territoryService', () => ({ ...jest.requireActual('@/services/territoryService'), fortifyHex: jest.fn() }));
jest.mock('@/services/tileClocks', () => ({ ...jest.requireActual('@/services/tileClocks'), getTileClocks: jest.fn() }));
jest.mock('@/services/toast', () => ({ showError: jest.fn(), showSuccess: jest.fn() }));
const mockHere = { latitude: 46.05, longitude: 14.5 };

const CLOCK = 'Show how long the tiles have left';
let screen: ReturnType<typeof create>;
const havePremium = (is_premium: boolean) => jest.mocked(getCurrentProfile).mockResolvedValue({ success: true, profile: { is_premium } } as never);
const open = () => act(async () => { screen = create(<MapScreen />); });
const find = (label: string) => screen.root.findAllByProps({ accessibilityLabel: label })[0];
const pressClock = () => act(async () => find(CLOCK).props.onPress());
const map = () => screen.root.findByType('TileMap').props;
const tap = (col: number) => act(async () => map().onTap({ col, row: 0 }));
const text = () => screen.root.findAll((node: { type: unknown }) => node.type === 'Text').map((node: { children: unknown[] }) => node.children.filter((child) => typeof child === 'string').join('')).join('\n');

/** Yours everywhere, and everybody's in view. */
const load = (mine: TileClock[] | null, nearby: TileClock[] | null) =>
  jest.mocked(getTileClocks).mockImplementation(async (bounds) => (bounds ? nearby : mine));

beforeEach(() => {
  jest.clearAllMocks();
  // Every load of the tiles is for a new area.
  mockTiles.reload.mockImplementation(async () => {
    mockTiles.area = { ...mockTiles.area };
  });
  havePremium(false);
  load([[1, 0, 168], [2, 0, 5]], [[1, 0, 168], [2, 0, 5], [3, 0, 408], [4, 0, 2]]);
});

it('shows the days on everybody’s tiles while the clock is on', async () => {
  await open();
  expect(map().clocks).toBeNull();
  await pressClock();
  const shown = new Map(map().clocks.map(([col, , hours]: TileClock) => [col, hours]));
  expect([...shown]).toEqual([[1, 168], [2, 5], [3, 408], [4, 2]]);
  // Luka's goes sooner, but this is about yours.
  expect(text()).toContain('Your first tile loses a level in 5 hours');
  expect(text()).toContain('keeps its level for 10 days. After that it loses one every day, and a run gives one back.');
  await pressClock();
  expect(map().clocks).toBeNull();
  expect(text()).not.toContain('first tile');
});

it('says 20 days with Premium, and offers it without', async () => {
  await open();
  await pressClock();
  const link = screen.root.findAll((node: { props: Record<string, unknown> }) => node.props.accessibilityRole === 'button' && !node.props.accessibilityLabel && !!node.props.onPress)[0];
  await act(async () => link.props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/premium-paywall', params: { lead: 'clock' } });

  havePremium(true);
  await open();
  await pressClock();
  expect(text()).toContain('keeps its level for 20 days');
  expect(text()).not.toContain('with Premium');
});

it('stays off when the days cannot be loaded', async () => {
  load(null, null);
  await open();
  await pressClock();
  expect(find(CLOCK).props.accessibilityState).toEqual({ selected: false });
  expect(showError).toHaveBeenCalledWith('The days didn’t load', 'Check your internet and try again.');
});

it('still shows yours when the others’ days cannot be loaded', async () => {
  load([[1, 0, 168]], null);
  await open();
  await pressClock();
  expect(map().clocks).toEqual([[1, 0, 168]]);
  await tap(3);
  expect(text()).not.toContain('left');
});

it('tells about one tile when it is tapped, also about a rival’s', async () => {
  await open();
  await tap(1);
  expect(text()).toContain('7 days left');
  expect(text()).toContain('Then it drops to level 3, and one more every day. Run over it for 10 new days.');
  await tap(2);
  expect(text()).toContain('5 hours left');
  expect(text()).toContain('Then it’s nobody’s.');
  await tap(3);
  expect(text()).toContain('17 days left');
  expect(text()).toContain('Then it drops to level 3, and one more every day, unless its owner runs over it.');
  await tap(4);
  expect(text()).toContain('2 hours left');
  expect(text()).toContain('Then it’s nobody’s, unless its owner runs over it.');
});

it('gets the new days after a tile was raised', async () => {
  jest.mocked(fortifyHex).mockResolvedValue({ success: true, new_level: 6, cost: 120 });
  await open();
  await tap(1);
  load([[1, 0, 240]], [[1, 0, 240]]);
  await act(async () => find('Raise to level 6 for 120 coins').props.onPress());
  expect(text()).toContain('10 days left');
});
