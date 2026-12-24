import PremiumPaywallScreen from '@/app/premium-paywall';
import { MONTHLY_PLAN, YEARLY_PLAN } from '@/constants/store-products';
import { askForPremium } from '@/services/premiumRequest';
import { getCurrentProfile } from '@/services/profileService';
import { showSuccess } from '@/services/toast';

const { act, create } = jest.requireActual('react-test-renderer');

const mockRouter = { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true };
let mockParams: Record<string, string> = {};
let mockStore: Record<string, unknown>;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useLocalSearchParams: () => mockParams }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/store-provider', () => ({ useStore: () => mockStore }));
jest.mock('@/components/premium/lead-picture', () => ({ LeadPicture: 'LeadPicture' }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));
jest.mock('@/services/haptics', () => ({ selectionAsync: jest.fn(), impactAsync: jest.fn(), ImpactFeedbackStyle: { Light: 'light' } }));
jest.mock('@/services/profileService', () => ({ getCurrentProfile: jest.fn() }));
jest.mock('@/services/toast', () => ({ showSuccess: jest.fn() }));
// The real sheet closes with an animation, which doesn't run here.
jest.mock('@/components/ui/bottom-sheet', () => ({
  BottomSheet: ({ ref, onClosed, children, overlay }: { ref: React.Ref<unknown>; onClosed: () => void; children: React.ReactNode; overlay: React.ReactNode }) => {
    jest.requireActual('react').useImperativeHandle(ref, () => ({ close: onClosed }));
    return [children, overlay];
  },
}));

const prices = {
  [YEARLY_PLAN.productId]: { displayPrice: '€29.99', amount: 29.99 },
  [MONTHLY_PLAN.productId]: { displayPrice: '€3.99', amount: 3.99 },
};
const have = (is_premium: boolean, premium_expires_at: string | null = null) =>
  jest.mocked(getCurrentProfile).mockResolvedValue({ success: true, profile: { is_premium, premium_expires_at } } as Awaited<ReturnType<typeof getCurrentProfile>>);

let screen: ReturnType<typeof create>;
const open = () => act(async () => { screen = create(<PremiumPaywallScreen />); });
const find = (label: string) => screen.root.findAllByProps({ accessibilityLabel: label })[0];
const press = (label: string) => act(async () => find(label).props.onPress());
const text = () => JSON.stringify(screen.toJSON());

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  mockStore = {
    isSupported: true, isLoadingPrices: false, prices, purchasingId: null, isRestoring: false, entitlementVersion: 0,
    buy: jest.fn(), restore: jest.fn(), reloadPrices: jest.fn(), manageSubscription: jest.fn(),
  };
  have(false);
});

it('opens with what was tapped, and says what it costs on the button', async () => {
  mockParams = { lead: 'heat' };
  await open();
  expect(text()).toContain('See where the fights are');
  expect(text()).toContain('Save 37%');
  // What the popup is about isn't listed a second time below.
  expect(text()).not.toContain('Hot zones');
  await press('Get Premium for €29.99 a year');
  expect(mockStore.buy).toHaveBeenCalledWith(YEARLY_PLAN.productId);
});

it('changes the button with the plan', async () => {
  await open();
  await press('Monthly, €3.99 a month');
  await press('Get Premium for €3.99 a month');
  expect(mockStore.buy).toHaveBeenCalledWith(MONTHLY_PLAN.productId);
  expect(text()).toContain('Renews every ');
});

it('turns on what they wanted once they have Premium', async () => {
  const onUnlocked = jest.fn();
  askForPremium(mockRouter, 'ghost', { onUnlocked });
  mockParams = { lead: 'ghost' };
  await open();
  have(true);
  mockStore = { ...mockStore, entitlementVersion: 1 };
  await act(async () => screen.update(<PremiumPaywallScreen />));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);
  expect(onUnlocked).toHaveBeenCalledTimes(1);
  expect(showSuccess).toHaveBeenCalledWith('Ghost run is on', 'Welcome to Premium.');
});

it('stays open when a purchase or restore brought no Premium', async () => {
  await open();
  mockStore = { ...mockStore, entitlementVersion: 1 };
  await act(async () => screen.update(<PremiumPaywallScreen />));
  expect(mockRouter.back).not.toHaveBeenCalled();
});

it('turns nothing on when they close it, or go on for free', async () => {
  const onUnlocked = jest.fn();
  mockParams = { lead: 'ghost' };
  for (const way of ['Close', 'Run without it']) {
    askForPremium(mockRouter, 'ghost', { onUnlocked });
    await open();
    await press(way);
  }
  expect(mockRouter.back).toHaveBeenCalledTimes(2);
  expect(onUnlocked).not.toHaveBeenCalled();
  expect(showSuccess).not.toHaveBeenCalled();
});

it('says so when the prices did not load, and tries again', async () => {
  mockStore = { ...mockStore, prices: {} };
  await open();
  expect(text()).toContain('The prices didn’t load');
  expect(find('Get Premium')).toBeUndefined();
  await press('Try again');
  expect(mockStore.reloadPrices).toHaveBeenCalledTimes(1);
});

it('waits for the prices before anything can be bought', async () => {
  mockStore = { ...mockStore, prices: {}, isLoadingPrices: true };
  await open();
  expect(text()).not.toContain('The prices didn’t load');
  expect(find('Get Premium').props.disabled).toBe(true);
});

it('shows no prices where nothing can be bought', async () => {
  mockStore = { ...mockStore, isSupported: false };
  await open();
  expect(text()).toContain('only get Premium on an iPhone');
  expect(text()).not.toContain('€');
  expect(text()).not.toContain('Restore');
});

it('never sells it twice', async () => {
  have(true, '2027-03-01T12:00:00Z');
  await open();
  expect(text()).toContain('You have Premium until March 1, 2027');
  expect(find('Get Premium for €29.99 a year')).toBeUndefined();
  await press('Manage or cancel');
  expect(mockStore.manageSubscription).toHaveBeenCalledTimes(1);
});
