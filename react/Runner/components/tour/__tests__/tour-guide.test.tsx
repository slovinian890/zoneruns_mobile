import { TourGuide, cardPlace } from '@/components/tour/tour-guide';
import { TOUR_STEPS } from '@/components/tour/tour-steps';
import { findTarget, tourTarget } from '@/components/tour/tour-targets';

const { act, create } = jest.requireActual('react-test-renderer');

let mockSegments: string[] = ['(tabs)'];
const mockRouter = {
  navigate: jest.fn((href: string) => {
    mockSegments = href.split('/').filter(Boolean);
  }),
};
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useSegments: () => mockSegments }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 50, bottom: 30, left: 0, right: 0 }) }));
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual('react-native');
  const chain: object = new Proxy({}, { get: () => () => chain });
  return { __esModule: true, default: { View }, FadeIn: chain, ReduceMotion: { System: 'system' } };
});
jest.mock('@/components/tour/tour-spotlight', () => ({ TourSpotlight: () => null }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));
jest.mock('@/services/supabase', () => ({ supabase: {} }));

const box = (x: number, y: number, width: number, height: number) =>
  ({ measureInWindow: (answer: (...place: number[]) => void) => answer(x, y, width, height) }) as never;

it('walks through every button on every tab and ends', async () => {
  jest.useFakeTimers();
  const onEnd = jest.fn();
  let guide: ReturnType<typeof create>;
  await act(async () => { guide = create(<TourGuide onEnd={onEnd} />); });
  const area = guide.root.findAll((node: { props: { onLayout?: unknown } }) => !!node.props.onLayout)[0];
  await act(async () => area.props.onLayout({ nativeEvent: { layout: { width: 390, height: 844 } } }));

  const titles: string[] = [];
  for (const step of TOUR_STEPS) {
    await act(async () => guide.update(<TourGuide onEnd={onEnd} />));
    await act(async () => { await jest.advanceTimersByTimeAsync(800); });
    titles.push(guide.root.findAllByProps({ accessibilityRole: 'header' })[0].props.children);
    const label = step === TOUR_STEPS[TOUR_STEPS.length - 1] ? 'Done' : 'Next';
    await act(async () => guide.root.findAllByProps({ label })[0].props.onPress());
  }
  expect(titles).toEqual(TOUR_STEPS.map(({ title }) => title));
  expect(onEnd).toHaveBeenCalledTimes(1);
  await act(async () => guide.unmount());
  jest.useRealTimers();
});

it('finds a button inside the tour’s own area, and only when it is in view', async () => {
  const area = box(0, 24, 390, 800);
  expect(await findTarget('feed-post', area)).toBeNull();
  tourTarget('feed-post')(box(300, 84, 38, 38));
  expect(await findTarget('feed-post', area)).toEqual({ x: 300, y: 60, width: 38, height: 38 });
  tourTarget('feed-post')(box(300, -60, 38, 38));
  expect(await findTarget('feed-post', area)).toBeNull();
  tourTarget('feed-post')(null);
  expect(await findTarget('feed-post', area)).toBeNull();
});

it('puts the text where it doesn’t cover the button', () => {
  const insets = { top: 50, bottom: 30 };
  expect(cardPlace({ x: 0, y: 700, width: 100, height: 60 }, 844, insets)).toMatchObject({ bottom: 156, justifyContent: 'flex-end' });
  expect(cardPlace({ x: 0, y: 60, width: 100, height: 40 }, 844, insets)).toMatchObject({ top: 112, justifyContent: 'flex-start' });
});
