import MapScreen from '@/app/(tabs)/map';
import type { HexCell } from '@/services/supabase';
import { getCurrentProfile } from '@/services/profileService';
import { buyTiles, getTileOffer, type TileOffer } from '@/services/tileShop';
import { getTileClocks } from '@/services/tileClocks';
import { showError, showSuccess } from '@/services/toast';

const { act, create } = jest.requireActual('react-test-renderer');

const mockRouter = { push: jest.fn() };
const tile = (hexCol: number, userId: string): HexCell => ({
  hexCol, hexRow: 0, userId, username: userId, trailColor: '#ff0000', hexSkin: null, level: 1, maxLevel: 2,
  bountyTotal: 0, myBounty: 0, ownerGroupId: null, groupName: null, groupColor: null,
});
const mockTiles = { tiles: [tile(1, 'me')], area: null, view: { current: null }, showArea: jest.fn(), reload: jest.fn(async () => {}) };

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

jest.mock('@/services/tileShop', () => ({ ...jest.requireActual('@/services/tileShop'), getTileOffer: jest.fn(), buyTiles: jest.fn() }));

let screen: ReturnType<typeof create>;
const havePremium = (is_premium: boolean) => jest.mocked(getCurrentProfile).mockResolvedValue({ success: true, profile: { is_premium } } as never);
const open = () => act(async () => { screen = create(<MapScreen />); });
const find = (label: string) => screen.root.findAllByProps({ accessibilityLabel: label })[0];
const press = (label: string) => act(async () => find(label).props.onPress());
const map = () => screen.root.findByType('TileMap').props;
const tap = (col: number, isCloseUp = true) => act(async () => map().onTap({ col, row: 0 }, isCloseUp));
const text = () => screen.root.findAll((node: { type: unknown }) => node.type === 'Text').map((node: { children: unknown[] }) => node.children.filter((child) => typeof child === 'string').join('')).join('\n');
const pickedCols = () => map().picked.map(({ col }: { col: number }) => col);
const offer = (cols: number[], prices: Partial<TileOffer> = {}): TileOffer => ({
  success: true, tiles: cols.map((col) => ({ col, row: 0, price: 20, fights: 0 })),
  start: 20 * cols.length, heat: 0, extra: 0, total: 20 * cols.length, left_today: 10, ...prices,
});

beforeEach(() => {
  jest.clearAllMocks();
  havePremium(true);
  jest.mocked(getTileClocks).mockResolvedValue([]);
  jest.mocked(getTileOffer).mockImplementation(async (tiles) => offer(tiles.map(({ col }) => col)));
});

it('shows what makes up the price and buys the tile for it', async () => {
  jest.mocked(getTileOffer).mockResolvedValue(offer([2], { tiles: [{ col: 2, row: 0, price: 50, fights: 3 }], heat: 30, extra: 5, total: 55, left_today: 9 }));
  jest.mocked(buyTiles).mockResolvedValue({ success: true, bought: 1, total: 55, left_today: 8 });
  await open();
  await tap(2);
  expect(text()).toContain('Free tile');
  expect(text()).toContain('Hot zone, 3 fights here this week');
  expect(text()).toContain('+30');
  expect(text()).toContain('Then you can buy 8 more today.');
  await press('Buy for 55 coins');
  expect(buyTiles).toHaveBeenCalledWith([{ col: 2, row: 0 }], 55);
  expect(showSuccess).toHaveBeenCalledWith('The tile is yours', '−55 coins');
  expect(mockTiles.reload).toHaveBeenCalledTimes(2);
  expect(pickedCols()).toEqual([]);
});

it('adds more tiles, takes one out again, and lets go of them for a taken tile', async () => {
  await open();
  await tap(2);
  await tap(3);
  expect(text()).toContain('2 free tiles');
  expect(find('Buy for 40 coins')).toBeTruthy();
  await tap(2);
  expect(pickedCols()).toEqual([3]);
  await tap(1);
  expect(pickedCols()).toEqual([]);
  expect(text()).toContain('Your tile');
});

it('never shows the price of other tiles', async () => {
  await open();
  await tap(2);
  jest.mocked(getTileOffer).mockReturnValue(new Promise(() => {}));
  await tap(3);
  expect(find('Buy for 20 coins')).toBeUndefined();
  expect(find('Finding the price').props.disabled).toBe(true);
});

it('says why a tile cannot be bought', async () => {
  jest.mocked(getTileOffer).mockResolvedValue({ success: false, reason: 'too_far' });
  await open();
  await tap(9);
  expect(text()).toContain('You can only buy tiles next to your land.');
});

it('asks again when the price went up meanwhile', async () => {
  jest.mocked(buyTiles).mockResolvedValue({ success: false, reason: 'price_changed' });
  await open();
  await tap(2);
  jest.mocked(getTileOffer).mockResolvedValue(offer([2], { heat: 10, total: 30 }));
  await press('Buy for 20 coins');
  expect(showError).toHaveBeenCalledWith('The tile wasn’t bought', 'The price just went up. Have a look at the new one.');
  expect(find('Buy for 30 coins')).toBeTruthy();
});

it('sends someone with too few coins to the store', async () => {
  jest.mocked(getTileOffer).mockResolvedValue(offer([2], { heat: 0, extra: 0, total: 501 }));
  await open();
  await tap(2);
  expect(text()).toContain('This costs 501 coins, and you have 500.');
  await press('Get coins');
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/store', params: { tab: 'coins' } });
});

it('offers Premium without asking for a price', async () => {
  havePremium(false);
  await open();
  await tap(2);
  await tap(3);
  expect(pickedCols()).toEqual([3]);
  expect(text()).toContain('With Premium you can also buy it.');
  expect(getTileOffer).not.toHaveBeenCalled();
  await press('Buy from 20 coins');
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/premium-paywall', params: { lead: 'tiles' } });
});

it('ignores free ground from far away, where tiles are too small to hit', async () => {
  await open();
  await tap(2, false);
  expect(pickedCols()).toEqual([]);
});
