
import CustomizeScreen from '@/app/customize';
import { getMyHeroes } from '@/services/heroesService';
import { cacheMyCard, getCachedMyCard, getMyProfileCard, type ProfileCard } from '@/services/profileCardService';
import { buyBanner, buyFrame, getBannerThemes, getPhotoFrames, saveProfileLook } from '@/services/profileLookService';
import { getAppSettings, updateAppSettings } from '@/services/appSettings';
import { finishPremiumRequest } from '@/services/premiumRequest';
import { getCurrentUserStats } from '@/services/statsService';
import { setTrailColor } from '@/services/trailColorService';
import { Alert } from 'react-native';
import { showError } from '@/services/toast';

jest.mock('@/services/toast', () => ({ showError: jest.fn(), showInfo: jest.fn(), showSuccess: jest.fn(), getToast: () => null, subscribeToToasts: () => () => {} }));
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
jest.mock('@/components/run/lock-preview', () => ({ LockPreview: 'LockPreview' }));
jest.mock('@/components/hero-sprite', () => ({ HeroSprite: () => null }));
jest.mock('@/services/haptics', () => ({
  selectionAsync: jest.fn(),
  notificationAsync: jest.fn(),
  NotificationFeedbackType: { Success: 'success' },
}));
jest.mock('@/services/heroesService', () => ({ getMyHeroes: jest.fn() }));
jest.mock('@/services/profileCardService', () => ({ cacheMyCard: jest.fn(), getCachedMyCard: jest.fn(), getMyProfileCard: jest.fn() }));
jest.mock('@/services/profileLookService', () => ({
  buyBanner: jest.fn(),
  buyFrame: jest.fn(),
  getBannerThemes: jest.fn(),
  getPhotoFrames: jest.fn(),
  saveProfileLook: jest.fn(),
}));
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
  frame: null,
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

const frames = [
  { slug: 'aurora', name: 'Aurora', coinCost: 0, owned: true },
  { slug: 'frost', name: 'Frost', coinCost: 150, owned: false },
  { slug: 'royal', name: 'Royal', coinCost: 300, owned: true },
];

const mockSave = jest.mocked(saveProfileLook);
const mockBuy = jest.mocked(buyBanner);
const mockBuyFrame = jest.mocked(buyFrame);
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
  jest.mocked(getPhotoFrames).mockResolvedValue(frames);
  mockSave.mockResolvedValue({ success: true });
  mockBuy.mockResolvedValue({ success: true, coins: 50 });
  mockBuyFrame.mockResolvedValue({ success: true, coins: 0 });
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
    expect(showError).toHaveBeenCalled();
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
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/premium-paywall', params: { lead: 'skins', pick: 'gold' } });
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('are saved right after getting Premium, and never without it', async () => {
    await open();
    await openTab('tiles');
    await press('Gold, Premium');
    await applyLook();
    await act(async () => finishPremiumRequest(true));
    expect(mockSave).toHaveBeenCalledWith({ hexSkin: 'gold' });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);

    mockSave.mockClear();
    await open();
    await openTab('tiles');
    await press('Gold, Premium');
    await applyLook();
    await act(async () => finishPremiumRequest(false));
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('names the banner on the paywall', async () => {
    await open();
    await openTab('banner');
    await press('Night, Premium');
    await applyLook();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/premium-paywall', params: { lead: 'banner', pick: 'night' } });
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
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/store', params: { tab: 'coins' } });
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

describe('photo frames', () => {
  const premiumCard = { ...card, is_premium: true };
  const openFrames = async () => {
    await open();
    await openTab('frame');
  };

  it('shows the photo instead of the hero while a frame is chosen', async () => {
    await open();
    expect(screen.root.findByType('CustomizePreview').props.showPhoto).toBe(false);
    await openTab('frame');
    expect(screen.root.findByType('CustomizePreview').props.showPhoto).toBe(true);
  });

  it('says what each one takes without Premium, and saving opens the paywall', async () => {
    await openFrames();
    // Bought before Premium ran out, so it only takes Premium.
    expect(find('Royal, Premium')).toBeDefined();
    expect(find('Aurora, Premium')).toBeDefined();
    await press('Frost, Premium + 150 coins');
    expect(previewed().frame).toBe('frost');
    await applyLook();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/premium-paywall', params: { lead: 'frames', pick: 'frost', coins: '150' } });
    expect(alert).not.toHaveBeenCalled();
    expect(mockBuyFrame).not.toHaveBeenCalled();
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('come with Premium when they cost nothing', async () => {
    mockCard.mockResolvedValue(premiumCard);
    await openFrames();
    await press('Aurora');
    await applyLook();
    expect(mockBuyFrame).not.toHaveBeenCalled();
    expect(mockSave).toHaveBeenCalledWith({ frame: 'aurora' });
    expect(cacheMyCard).toHaveBeenCalledWith({ ...premiumCard, frame: 'aurora' });
  });

  it('are bought with coins, after saying that they need Premium to show', async () => {
    mockCard.mockResolvedValue(premiumCard);
    await openFrames();
    await press('Frost, 150 coins');
    await applyLook();
    expect(alert).toHaveBeenCalledWith(
      'Buy Frost for 150 coins?',
      'You have 150 coins. Photo frames only show while you have Premium.',
      expect.anything(),
    );
    expect(mockBuyFrame).not.toHaveBeenCalled();
    await pressInAlert('Buy');
    expect(mockBuyFrame).toHaveBeenCalledWith('frost');
    expect(mockBuy).not.toHaveBeenCalled();
    expect(mockSave).toHaveBeenCalledWith({ frame: 'frost' });
  });

  it('open the paywall when Premium turns out to have ended', async () => {
    mockCard.mockResolvedValue(premiumCard);
    mockBuyFrame.mockResolvedValue({ success: false, reason: 'premium_only' });
    await openFrames();
    await press('Frost, 150 coins');
    await applyLook();
    await pressInAlert('Buy');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/premium-paywall', params: { lead: 'frames', pick: 'frost', coins: '150' } });
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('can be taken off, and there is nothing to save without one', async () => {
    mockCard.mockResolvedValue({ ...premiumCard, frame: 'royal' });
    await openFrames();
    await press('No frame');
    expect(previewed().frame).toBeNull();
    await applyLook();
    expect(mockSave).toHaveBeenCalledWith({ frame: 'none' });
  });

  it('are bought together with a banner for one price', async () => {
    haveCoins(300);
    mockCard.mockResolvedValue(premiumCard);
    await openFrames();
    await press('Frost, 150 coins');
    await openTab('banner');
    await press('Dawn, 100 coins');
    await applyLook();
    expect(alert).toHaveBeenCalledWith('Buy Dawn and Frost for 250 coins?', expect.stringContaining('You have 300 coins.'), expect.anything());
    await pressInAlert('Buy');
    expect(mockBuy).toHaveBeenCalledWith('dawn');
    expect(mockBuyFrame).toHaveBeenCalledWith('frost');
    expect(mockSave).toHaveBeenCalledWith({ banner: 'dawn', frame: 'frost' });
  });

  it('are not saved when only the banner could be bought, which is not charged twice', async () => {
    haveCoins(300);
    mockCard.mockResolvedValue(premiumCard);
    mockBuyFrame.mockResolvedValueOnce({ success: false });
    await openFrames();
    await press('Frost, 150 coins');
    await openTab('banner');
    await press('Dawn, 100 coins');
    await applyLook();
    await pressInAlert('Buy');
    expect(mockSave).not.toHaveBeenCalled();
    await applyLook();
    expect(alert).toHaveBeenLastCalledWith('Buy Frost for 150 coins?', expect.anything(), expect.anything());
    await pressInAlert('Buy');
    expect(mockBuy).toHaveBeenCalledTimes(1);
    expect(mockSave).toHaveBeenCalledWith({ banner: 'dawn', frame: 'frost' });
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

describe('the lock screen', () => {
  const have = (is_premium: boolean) => mockCard.mockResolvedValue({ ...card, is_premium });
  beforeEach(() => act(async () => updateAppSettings({ lockScreenLook: 'trail' })));

  it('shows the map before it asks for Premium, and turns it on after they got it', async () => {
    await open();
    await openTab('lock');
    await press('Map, Premium');
    expect(screen.root.findByType('LockPreview').props.look).toBe('map');
    await applyLook();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/premium-paywall', params: { lead: 'lockscreen', pick: 'map' } });
    expect(getAppSettings().lockScreenLook).toBe('trail');
    await act(async () => finishPremiumRequest(true));
    expect(getAppSettings().lockScreenLook).toBe('map');
    expect(mockSave).not.toHaveBeenCalled();
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('stays on this phone, next to a look that goes to the profile', async () => {
    have(true);
    await open();
    await press('Hot Pink');
    await openTab('lock');
    await press('Map');
    await applyLook();
    expect(mockSave).toHaveBeenCalledWith({ trailColor: '#E91E63' });
    expect(getAppSettings().lockScreenLook).toBe('map');
  });

  it('goes back to the trail when Premium ends', async () => {
    await act(async () => updateAppSettings({ lockScreenLook: 'map' }));
    await open();
    await openTab('lock');
    expect(screen.root.findByType('LockPreview').props.look).toBe('trail');
  });
});
