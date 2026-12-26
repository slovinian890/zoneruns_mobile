import MapScreen from '@/app/(tabs)/map';
import type { HexCell } from '@/services/supabase';
import { getLiveRuns, type LiveRun } from '@/services/liveTiles';
import { finishPremiumRequest } from '@/services/premiumRequest';
import { getCurrentProfile } from '@/services/profileService';
import { getTileClocks } from '@/services/tileClocks';

const { act, create } = jest.requireActual('react-test-renderer');

const mockRouter = { push: jest.fn() };
const tile = (hexCol: number, userId: string, level = 4): HexCell => ({
  hexCol, hexRow: 0, userId, username: userId, trailColor: '#ff0000', hexSkin: null, level, maxLevel: 5,
  bountyTotal: 0, myBounty: 0, ownerGroupId: null, groupName: null, groupColor: null,
});
const mockTiles = { tiles: [tile(1, 'me'), tile(2, 'me', 1), tile(3, 'luka'), tile(4, 'luka', 1)], area: { minLat: 1, minLng: 2, maxLat: 3, maxLng: 4 }, view: { current: { minLat: 46, minLng: 14, maxLat: 46.1, maxLng: 15 } }, showArea: jest.fn(), reload: jest.fn(async () => {}) };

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
jest.mock('@/components/ui/avatar', () => ({ Avatar: () => null }));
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
jest.mock('@/services/liveTiles', () => ({ getLiveRuns: jest.fn() }));
jest.mock('@/services/locationTask', () => ({ getCachedLocation: jest.fn(async () => null) }));
jest.mock('@/services/profileService', () => ({ getCachedIsPremium: jest.fn(async () => null), getCurrentProfile: jest.fn() }));
jest.mock('@/services/statsService', () => ({ getCachedCoins: jest.fn(async () => 500), getCurrentUserStats: jest.fn(async () => ({ stats: { coins: 500 } })) }));
jest.mock('@/services/supabase', () => ({ supabase: {} }));
jest.mock('@/services/territoryService', () => ({ ...jest.requireActual('@/services/territoryService'), fortifyHex: jest.fn() }));
jest.mock('@/services/tileClocks', () => ({ ...jest.requireActual('@/services/tileClocks'), getTileClocks: jest.fn() }));
jest.mock('@/services/toast', () => ({ showError: jest.fn(), showSuccess: jest.fn() }));
const mockHere = { latitude: 46.05, longitude: 14.5 };

let screen: ReturnType<typeof create>;
const havePremium = (is_premium: boolean) => jest.mocked(getCurrentProfile).mockResolvedValue({ success: true, profile: { is_premium } } as never);
const open = () => act(async () => { screen = create(<MapScreen />); });
const press = (label: string) => act(async () => screen.root.findAll((node: { props: Record<string, unknown> }) => String(node.props.accessibilityLabel).startsWith(label) && !!node.props.onPress)[0].props.onPress());
const map = () => screen.root.findByType('TileMap').props;
const text = () => screen.root.findAll((node: { type: unknown }) => node.type === 'Text').map((node: { children: unknown[] }) => node.children.filter((child) => typeof child === 'string').join('')).join('\n');
const pass = (ms: number) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const switchOn = async () => {
  await press('More on the map');
  await press('Running now');
};
const ana = (tiles: LiveRun['tiles']): LiveRun => ({ userId: 'ana', name: 'Ana', avatarUrl: null, color: '#00ff00', tiles });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  havePremium(true);
  jest.mocked(getTileClocks).mockResolvedValue([[1, 0, 100]]);
  jest.mocked(getLiveRuns).mockResolvedValue([ana([[1, 0], [2, 0]])]);
});
afterEach(async () => {
  await act(async () => screen.unmount());
  jest.useRealTimers();
});

it('keeps asking who is running while it is on, and only then', async () => {
  await open();
  await pass(30_000);
  expect(getLiveRuns).not.toHaveBeenCalled();

  await switchOn();
  await pass(0);
  expect(text()).toContain('1 running now');
  expect(map().live.runs).toEqual([expect.objectContaining({ id: 'ana', tiles: [[1, 0], [2, 0]] })]);

  jest.mocked(getLiveRuns).mockResolvedValue([ana([[1, 0], [2, 0], [3, 0]])]);
  await pass(10_000);
  expect(map().live.runs[0].tiles).toHaveLength(3);

  await switchOn(); // the same buttons switch it off
  expect(map().live.runs).toBeNull();
  const asked = jest.mocked(getLiveRuns).mock.calls.length;
  await pass(30_000);
  expect(getLiveRuns).toHaveBeenCalledTimes(asked);
});

it('offers Premium instead, and turns on once they have it', async () => {
  havePremium(false);
  await open();
  await switchOn();
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/premium-paywall', params: { lead: 'live' } });
  expect(getLiveRuns).not.toHaveBeenCalled();
  await act(async () => finishPremiumRequest(true));
  await pass(0);
  expect(text()).toContain('1 running now');
});

it('says so when nobody runs or it cannot load', async () => {
  jest.mocked(getLiveRuns).mockResolvedValue([]);
  await open();
  await switchOn();
  await pass(0);
  expect(text()).toContain('Nobody is running live right now');
  jest.mocked(getLiveRuns).mockResolvedValue(null);
  await pass(10_000);
  expect(text()).toContain('Live runs didn’t load');
});

it('makes room for the clock', async () => {
  await open();
  await switchOn();
  await press('Show how long the tiles have left');
  expect(map().live.runs).toBeNull();
  expect(map().clocks).not.toBeNull();
});
