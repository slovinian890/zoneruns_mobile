import StoreScreen from '@/app/store';
import { COIN_PACKS } from '@/constants/store-products';
import { getMyHeroes, unlockHero } from '@/services/heroesService';
import { getMyProfileCard, type ProfileCard } from '@/services/profileCardService';
import { buyBanner, buyFrame, getBannerThemes, getPhotoFrames, saveProfileLook } from '@/services/profileLookService';
import { getCurrentProfile } from '@/services/profileService';
import { getCurrentUserStats } from '@/services/statsService';
import { showError } from '@/services/toast';

const { act, create } = jest.requireActual('react-test-renderer');

const mockRouter = { push: jest.fn(), back: jest.fn() };
let mockParams: Record<string, string> = {};
let mockStore: Record<string, unknown>;
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ambient-background', () => ({ useAmbientVariant: jest.fn() }));
jest.mock('@/components/store-provider', () => ({ useStore: () => mockStore }));
jest.mock('@/components/ui/screen-header', () => ({ ScreenHeader: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/components/ui/segmented-control', () => ({ SegmentedControl: 'SegmentedControl' }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));
jest.mock('@/components/ui/avatar', () => ({ Avatar: () => null }));
jest.mock('@/components/premium/lead-picture', () => ({ LeadPicture: () => null }));
jest.mock('@/components/profile/customize-preview', () => ({ CustomizePreview: 'CustomizePreview' }));
jest.mock('@/components/hero-sprite', () => ({ HeroSprite: () => null }));
jest.mock('@/components/heroes/hero-forms', () => ({ HeroForms: () => null }));
jest.mock('@/components/heroes/hero-post-sheet', () => ({ HeroPostSheet: 'HeroPostSheet' }));
jest.mock('@/components/ui/bottom-sheet', () => ({
  BottomSheet: ({ ref, onClosed, children }: { ref: React.Ref<unknown>; onClosed: () => void; children: React.ReactNode }) => {
    jest.requireActual('react').useImperativeHandle(ref, () => ({ close: onClosed }));
    return children;
  },
}));
jest.mock('@/services/authService', () => ({}));
jest.mock('@/services/haptics', () => ({
  impactAsync: jest.fn(), selectionAsync: jest.fn(), notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: 'light' }, NotificationFeedbackType: { Success: 'success' },
}));
jest.mock('@/services/heroesService', () => ({
  getMyHeroes: jest.fn(), unlockHero: jest.fn(),
  RARITY_COLORS: { common: '#111111', rare: '#222222', epic: '#333333', legendary: '#444444' },
}));
jest.mock('@/services/profileCardService', () => ({ cacheMyCard: jest.fn(), getCachedMyCard: async () => null, getMyProfileCard: jest.fn() }));
jest.mock('@/services/profileLookService', () => ({
  buyBanner: jest.fn(), buyFrame: jest.fn(), getBannerThemes: jest.fn(), getPhotoFrames: jest.fn(), saveProfileLook: jest.fn(),
}));
jest.mock('@/services/profileService', () => ({ getCurrentProfile: jest.fn() }));
jest.mock('@/services/runsService', () => ({ localDateYmd: () => '2026-12-24' }));
jest.mock('@/services/statsService', () => ({ getCachedCoins: async () => null, getCurrentUserStats: jest.fn() }));
jest.mock('@/services/toast', () => ({ showError: jest.fn(), showSuccess: jest.fn() }));

const kitsune = { hero_id: 'h1', slug: 'kitsune', name: 'Kitsune', rarity: 'epic' as const, unlock_cost: 150, owned: false, tier: null, is_active: false };
const cleric = { ...kitsune, hero_id: 'h2', slug: 'cleric', name: 'Cleric', rarity: 'common' as const, unlock_cost: 30, owned: true, tier: 3 };
const card = { id: 'me', avatar_url: null, banner_theme: 'plain', frame: null, hero: null, cells: [] } as unknown as ProfileCard;

const have = (coins: number, is_premium = false) => {
  jest.mocked(getCurrentUserStats).mockResolvedValue({ success: true, stats: { coins } } as Awaited<ReturnType<typeof getCurrentUserStats>>);
  jest.mocked(getCurrentProfile).mockResolvedValue({ success: true, profile: { is_premium } } as Awaited<ReturnType<typeof getCurrentProfile>>);
};

let screen: ReturnType<typeof create>;
const open = (tab = 'heroes') => {
  mockParams = { tab };
  return act(async () => { screen = create(<StoreScreen />); });
};
const find = (label: string) => screen.root.findAllByProps({ accessibilityLabel: label })[0];
const press = (label: string) => act(async () => find(label).props.onPress());
type Shown = string | null | { children: Shown[] | null } | Shown[];
const read = (shown: Shown): string =>
  typeof shown === 'string' ? shown : Array.isArray(shown) ? shown.map(read).join('') : read(shown?.children ?? []);
/** Every word on the screen. */
const text = () => read(screen.toJSON());

beforeEach(() => {
  jest.clearAllMocks();
  const prices = Object.fromEntries(COIN_PACKS.map(({ productId }, i) => [productId, { displayPrice: `$${i + 1}`, amount: i + 1 }]));
  mockStore = {
    isSupported: true, isLoadingPrices: false, prices, purchasingId: null, isRestoring: false, entitlementVersion: 0,
    buy: jest.fn(), restore: jest.fn(), reloadPrices: jest.fn(), manageSubscription: jest.fn(),
  };
  have(200);
  jest.mocked(getMyHeroes).mockResolvedValue([kitsune, cleric]);
  jest.mocked(getMyProfileCard).mockResolvedValue(card);
  jest.mocked(getPhotoFrames).mockResolvedValue([
    { slug: 'aurora', name: 'Aurora', coinCost: 0, owned: true },
    { slug: 'frost', name: 'Frost', coinCost: 150, owned: false },
  ]);
  jest.mocked(getBannerThemes).mockResolvedValue([
    { slug: 'plain', name: 'Plain', coinCost: 0, premiumOnly: false, owned: true },
    { slug: 'dawn', name: 'Dawn', coinCost: 100, premiumOnly: false, owned: false },
  ]);
  jest.mocked(saveProfileLook).mockResolvedValue({ success: true });
  jest.mocked(unlockHero).mockResolvedValue({ success: true } as Awaited<ReturnType<typeof unlockHero>>);
});

describe('buying a hero', () => {
  it('shows it, says what is left, and offers to use it', async () => {
    await open();
    await press('Kitsune, epic, 150 coins');
    expect(text()).toContain('Epic hero');
    expect(unlockHero).not.toHaveBeenCalled();

    jest.mocked(getMyHeroes).mockResolvedValue([{ ...kitsune, owned: true, tier: 1 }, cleric]);
    await press('Buy for 150');
    expect(unlockHero).toHaveBeenCalledWith('h1');
    expect(text()).toContain('Kitsune is yours');
    expect(saveProfileLook).not.toHaveBeenCalled();

    await press('Use it now');
    expect(saveProfileLook).toHaveBeenCalledWith({ heroId: 'h1' });
    expect(text()).not.toContain('Kitsune is yours');
  });

  it('can be posted from there', async () => {
    await open();
    await press('Kitsune, epic, 150 coins');
    await press('Buy for 150');
    await press('Post to Feed');
    expect(screen.root.findByType('HeroPostSheet').props.moment).toMatchObject({ kind: 'unlocked', hero: { hero_id: 'h1' } });
  });

  it('says so when it did not work', async () => {
    jest.mocked(unlockHero).mockResolvedValue({ success: false } as Awaited<ReturnType<typeof unlockHero>>);
    await open();
    await press('Kitsune, epic, 150 coins');
    await press('Buy for 150');
    expect(showError).toHaveBeenCalledWith('Kitsune wasn’t bought', 'Check your internet and try again.');
    expect(text()).not.toContain('Kitsune is yours');
  });
});

describe('with too few coins', () => {
  beforeEach(() => have(90));

  it('offers the smallest pack that is enough', async () => {
    await open();
    await press('Kitsune, epic, 150 coins');
    expect(find('Buy for 150')).toBeUndefined();
    await press('Get 100 coins for $1');
    expect(mockStore.buy).toHaveBeenCalledWith(COIN_PACKS[0].productId);
  });

  it('turns into buying once the coins are there', async () => {
    await open();
    await press('Kitsune, epic, 150 coins');
    have(190);
    mockStore = { ...mockStore, entitlementVersion: 1 };
    await act(async () => screen.update(<StoreScreen />));
    expect(find('Buy for 150')).toBeDefined();
  });

  it('shows the free ways where nothing can be bought with money', async () => {
    mockStore = { ...mockStore, isSupported: false };
    await open();
    expect(text()).not.toContain('$');
    await press('Kitsune, epic, 150 coins');
    await press('See how to get coins');
    expect(text()).toContain('Get coins for free');
    expect(text()).not.toContain('$');
  });
});

describe('frames and banners', () => {
  it('send them to Premium with the frame they picked', async () => {
    await open('frames');
    await press('Frost, 150 coins');
    await press('Get it with Premium');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/premium-paywall', params: { lead: 'frames', pick: 'frost', coins: '150' } });
    expect(buyFrame).not.toHaveBeenCalled();
  });

  it('are tried on before buying', async () => {
    jest.mocked(buyBanner).mockResolvedValue({ success: true, coins: 100 });
    await open('banners');
    await press('Dawn, 100 coins');
    const preview = screen.root.findAllByProps({}).find(({ props }: { props: { onLayout?: unknown } }) => props.onLayout && !('hitSlop' in props));
    await act(async () => preview.props.onLayout({ nativeEvent: { layout: { width: 300, height: 190 } } }));
    expect(screen.root.findByType('CustomizePreview').props.card.banner_theme).toBe('dawn');
    await press('Buy for 100');
    expect(buyBanner).toHaveBeenCalledWith('dawn');
  });
});

it('offers to try again when a tab did not load', async () => {
  jest.mocked(getPhotoFrames).mockResolvedValue(null);
  await open('frames');
  expect(text()).toContain('This didn’t load');
});

it('lets members manage Premium instead of buying it', async () => {
  have(200, true);
  await open();
  await press('You have Premium. Tap to manage or cancel.');
  expect(mockStore.manageSubscription).toHaveBeenCalledTimes(1);
  expect(mockRouter.push).not.toHaveBeenCalled();
});
