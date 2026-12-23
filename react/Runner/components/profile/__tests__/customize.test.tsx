import { Alert } from 'react-native';

import CustomizeScreen from '@/app/customize';
import { getMyHeroes } from '@/services/heroesService';
import { cacheMyCard, getCachedMyCard, getMyProfileCard, type ProfileCard } from '@/services/profileCardService';
import { buyBanner, getBannerThemes, saveProfileLook } from '@/services/profileLookService';
import { getCurrentUserStats } from '@/services/statsService';
import { setTrailColor } from '@/services/trailColorService';

const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;

const mockRouter = { push: jest.fn(), back: jest.fn() };
let mockFocus: () => void;
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null, getAchievementIconName: () => 'star.fill' }));
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useFocusEffect: (effect: () => void) => {
    mockFocus = effect;
    jest.requireActual('react').useEffect(effect, [effect]);
  },
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ambient-background', () => ({ useAmbientVariant: jest.fn() }));
jest.mock('@/components/ui/screen-header', () => ({ ScreenHeader: () => null }));
jest.mock('@/components/ui/segmented-control', () => ({ SegmentedControl: 'SegmentedControl' }));
jest.mock('@/components/profile/customize-preview', () => ({ CustomizePreview: 'CustomizePreview' }));
jest.mock('@/components/hero-sprite', () => ({ HeroSprite: () => null }));
jest.mock('@/services/haptics', () => ({
  selectionAsync: jest.fn(),
  notificationAsync: jest.fn(),
  NotificationFeedbackType: { Success: 'success' },
}));
jest.mock('@/services/heroesService', () => ({ getMyHeroes: jest.fn() }));
jest.mock('@/services/profileCardService', () => ({ cacheMyCard: jest.fn(), getCachedMyCard: jest.fn(), getMyProfileCard: jest.fn() }));
jest.mock('@/services/profileLookService', () => ({ buyBanner: jest.fn(), getBannerThemes: jest.fn(), saveProfileLook: jest.fn() }));
jest.mock('@/services/runsService', () => ({ localDateYmd: () => '2026-12-23' }));
jest.mock('@/services/statsService', () => ({ getCurrentUserStats: jest.fn() }));
jest.mock('@/services/trailColorService', () => ({
  ...jest.requireActual('@/services/trailColorService'),
  setTrailColor: jest.fn(),
}));

const card = {
  id: 'me',
  username: 'maja',
  trail_color: '#4FC3F7',
  is_premium: false,
  hex_skin: 'solid',
  banner_theme: 'plain',
  hero: { id: 'h1', slug: 'angel', name: 'Angel', rarity: 'common', tier: 2 },
  cells: [],
} as unknown as ProfileCard;

const hero = { hero_id: 'h1', slug: 'angel', name: 'Angel', rarity: 'common' as const, unlock_cost: 0, owned: true, tier: 2, is_active: true };
const heroes = [
  hero,
  { ...hero, hero_id: 'h2', slug: 'phoenix', name: 'Phoenix', tier: 5, is_active: false },
  { ...hero, hero_id: 'h3', slug: 'cleric', name: 'Cleric', owned: false, tier: null, is_active: false },
];
const themes = [
  { slug: 'plain', name: 'Plain', coinCost: 0, premiumOnly: false, owned: true },
  { slug: 'dawn', name: 'Dawn', coinCost: 100, premiumOnly: false, owned: false },
  { slug: 'night', name: 'Night', coinCost: 0, premiumOnly: true, owned: false },
];

const mockSave = jest.mocked(saveProfileLook);
const mockBuy = jest.mocked(buyBanner);
const mockCard = jest.mocked(getMyProfileCard);
const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

const haveCoins = (coins: number) =>
  jest.mocked(getCurrentUserStats).mockResolvedValue({ success: true, stats: { coins } } as Awaited<ReturnType<typeof getCurrentUserStats>>);

let screen: ReactTestRenderer;
const open = () => act(async () => { screen = create(<CustomizeScreen />); });
const find = (label: string) => screen.root.findAllByProps({ accessibilityLabel: label })[0];
const press = (label: string) => act(async () => find(label).props.onPress());
const openTab = (tab: string) => act(async () => screen.root.findByType('SegmentedControl').props.onChange(tab));
const applyLook = () => press('Use this look');
const pressInAlert = (text: string) =>
  act(async () => alert.mock.calls.at(-1)?.[2]?.find((button) => button.text === text)?.onPress?.());
const previewed = () => screen.root.findByType('CustomizePreview').props.card;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getCachedMyCard).mockResolvedValue(null);
  mockCard.mockResolvedValue(card);
  jest.mocked(getMyHeroes).mockResolvedValue(heroes);
  jest.mocked(getBannerThemes).mockResolvedValue(themes);
  mockSave.mockResolvedValue({ success: true });
  mockBuy.mockResolvedValue({ success: true, coins: 50 });
  haveCoins(150);
});

describe('saving', () => {
  it('has nothing to save until something differs', async () => {
    await open();
    expect(find('Use this look').props.accessibilityState.disabled).toBe(true);
    await press('Hot Pink');
    expect(find('Use this look').props.accessibilityState.disabled).toBe(false);
    await press('Absolute Zero');
    expect(find('Use this look').props.accessibilityState.disabled).toBe(true);
  });

  it('sends only what changed, so a lapsed Premium skin is not overwritten', async () => {
    await open();
    await openTab('tiles');
    await press('Trail color');
    await openTab('trail');
    await press('Hot Pink');
    await applyLook();

    expect(mockSave).toHaveBeenCalledWith({ trailColor: '#E91E63' });
    expect(setTrailColor).toHaveBeenCalledWith('#E91E63');
    expect(cacheMyCard).toHaveBeenCalledWith({ ...card, trail_color: '#E91E63' });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('offers only owned heroes and leaves the trail colour alone', async () => {
    await open();
    await openTab('hero');
    expect(screen.root.findAllByProps({ accessibilityLabel: 'Cleric' })).toHaveLength(0);
    await press('Phoenix');
    await applyLook();

    expect(mockSave).toHaveBeenCalledWith({ heroId: 'h2' });
    expect(setTrailColor).not.toHaveBeenCalled();
    expect(cacheMyCard).toHaveBeenCalledWith({
      ...card,
      hero: { id: 'h2', slug: 'phoenix', name: 'Phoenix', rarity: 'common', tier: 5 },
    });
  });

  it('stays open with the picks when saving fails', async () => {
    mockSave.mockResolvedValue({ success: false });
    await open();
    await press('Hot Pink');
    await applyLook();
    expect(alert).toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(cacheMyCard).not.toHaveBeenCalled();
    expect(previewed().trail_color).toBe('#E91E63');
  });
});

describe('Premium looks', () => {
  it('can be previewed without Premium, and saving opens the paywall', async () => {
    await open();
    await openTab('tiles');
    await press('Gold, Premium');
    expect(previewed().hex_skin).toBe('gold');
    await applyLook();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/premium-paywall', params: { feature: 'Animated hex skins' } });
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('names the banner on the paywall', async () => {
    await open();
    await openTab('banner');
    await press('Night, Premium');
    await applyLook();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/premium-paywall', params: { feature: 'Night banner' } });
  });

  it('keeps the picks after the paywall and then saves them', async () => {
    await open();
    await openTab('tiles');
    await press('Gold, Premium');
    await applyLook();
    mockCard.mockResolvedValue({ ...card, is_premium: true });
    await act(async () => mockFocus());
    expect(previewed().hex_skin).toBe('gold');
    await applyLook();
    expect(mockSave).toHaveBeenCalledWith({ hexSkin: 'gold' });
  });

  it('waits for a reload that is still running before asking for Premium', async () => {
    await open();
    await openTab('tiles');
    await press('Gold, Premium');
    let finish!: (fresh: ProfileCard) => void;
    mockCard.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await act(async () => mockFocus());
    // Not awaited: it can't finish before the reload does.
    await act(async () => { find('Use this look').props.onPress(); });
    expect(mockRouter.push).not.toHaveBeenCalled();
    await act(async () => finish({ ...card, is_premium: true }));
    expect(mockSave).toHaveBeenCalledWith({ hexSkin: 'gold' });
    expect(mockRouter.push).not.toHaveBeenCalled();
  });
});

describe('buying a banner', () => {
  const pickDawn = async () => {
    await open();
    await openTab('banner');
    await press('Dawn, 100 coins');
    await applyLook();
  };

  it('asks first, then buys and saves', async () => {
    await pickDawn();
    expect(alert).toHaveBeenCalledWith('Buy Dawn for 100 coins?', 'You have 150 coins.', expect.anything());
    expect(mockBuy).not.toHaveBeenCalled();
    await pressInAlert('Buy');
    expect(mockBuy).toHaveBeenCalledWith('dawn');
    expect(mockSave).toHaveBeenCalledWith({ banner: 'dawn' });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('says how many coins are missing', async () => {
    haveCoins(60);
    await pickDawn();
    expect(alert).toHaveBeenCalledWith('Dawn costs 100 coins', 'You have 60, so you need 40 more.', expect.anything());
    await pressInAlert('Get coins');
    expect(mockRouter.push).toHaveBeenCalledWith('/store');
    expect(mockBuy).not.toHaveBeenCalled();
  });

  it('does not save when buying fails', async () => {
    mockBuy.mockResolvedValue({ success: false });
    await pickDawn();
    await pressInAlert('Buy');
    expect(mockSave).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
  });

  it('does not charge again when only the saving failed', async () => {
    mockSave.mockResolvedValueOnce({ success: false });
    await pickDawn();
    await pressInAlert('Buy');
    await applyLook();
    expect(mockBuy).toHaveBeenCalledTimes(1);
    expect(mockSave).toHaveBeenCalledTimes(2);
  });
});

describe('loading', () => {
  it('offers to try again when nothing could be loaded', async () => {
    mockCard.mockResolvedValue(null);
    await open();
    mockCard.mockResolvedValue(card);
    await press('Try again');
    expect(previewed().username).toBe('maja');
  });

  it('shows the saved card when the network fails', async () => {
    jest.mocked(getCachedMyCard).mockResolvedValue(card);
    mockCard.mockResolvedValue(null);
    await open();
    expect(previewed().username).toBe('maja');
  });
});
