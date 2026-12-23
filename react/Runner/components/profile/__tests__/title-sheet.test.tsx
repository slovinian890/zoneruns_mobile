import type { RunnerTitle } from '@/services/profileLookService';

import { sortTitles, TitleSheet } from '../title-sheet';

// Comes with jest-expo, which doesn't bring its types along.
const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ui/drag-dismiss-sheet', () => ({
  DragDismissSheet: ({ header, children }: { header: unknown; children: unknown }) =>
    jest.requireActual('react').createElement('Sheet', null, header, children),
}));
jest.mock('@/components/ui/list-row', () => ({ listRowDividerStyle: {} }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));
jest.mock('@/services/haptics', () => ({ selectionAsync: jest.fn() }));

const makeTitle = (slug: string, progress: number, goal: number, earned = false): RunnerTitle => ({
  slug, name: slug, requirement: `Reach ${goal}`, color: '#ffffff', goal, progress, earned, is_new: false,
});

const onWear = jest.fn();
const onRetry = jest.fn();

async function open(titles: RunnerTitle[], worn: string | null = null, isLoading = false): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(
      <TitleSheet
        visible
        titles={titles}
        isLoading={isLoading}
        worn={worn}
        onClose={jest.fn()}
        onWear={onWear}
        onRetry={onRetry}
      />,
    );
  });
  return renderer;
}

const row = (renderer: ReactTestRenderer) =>
  renderer.root.findAll(
    (node: { props: Record<string, unknown> }) => node.props.accessibilityRole === 'radio' && node.props.onPress,
  )[0];
const tap = (renderer: ReactTestRenderer) => act(async () => row(renderer).props.onPress());

beforeEach(() => jest.clearAllMocks());

describe('sortTitles', () => {
  it('puts earned ones first in their own order, then the closest ones', () => {
    const titles = [
      makeTitle('far', 10, 100),
      makeTitle('first', 12, 10, true),
      makeTitle('close', 4, 5),
      makeTitle('second', 900, 10, true),
    ];
    expect(sortTitles(titles).map((title) => title.slug)).toEqual(['first', 'second', 'close', 'far']);
    expect(titles[0].slug).toBe('far');
  });
});

it('says when the titles are still loading, and offers to try again when they failed', async () => {
  const labelled = (renderer: ReactTestRenderer, accessibilityLabel: string) =>
    renderer.root.findAllByProps({ accessibilityLabel });

  const loading = await open([], null, true);
  expect(labelled(loading, 'Loading titles').length).toBeGreaterThan(0);
  expect(labelled(loading, 'Try again')).toHaveLength(0);

  const failed = await open([]);
  expect(labelled(failed, 'Loading titles')).toHaveLength(0);
  await act(async () => labelled(failed, 'Try again')[0].props.onPress());
  expect(onRetry).toHaveBeenCalledTimes(1);
});

it('wears an earned title', async () => {
  const title = makeTitle('early-bird', 10, 10, true);
  const renderer = await open([title], 'another');
  expect(row(renderer).props.accessibilityState).toEqual({ checked: false, disabled: false });
  await tap(renderer);
  expect(onWear).toHaveBeenCalledWith(title);
});

it('takes the worn title off', async () => {
  const renderer = await open([makeTitle('early-bird', 10, 10, true)], 'early-bird');
  expect(row(renderer).props.accessibilityState.checked).toBe(true);
  await tap(renderer);
  expect(onWear).toHaveBeenCalledWith(null);
});

it("can't be tapped before it's earned", async () => {
  const renderer = await open([makeTitle('early-bird', 9.9, 10)]);
  expect(row(renderer).props.disabled).toBe(true);
  // Rounded down: "10 of 10" would look earned.
  expect(row(renderer).props.accessibilityLabel).toContain('9 of 10');
});

it('never shows more progress than the goal', async () => {
  const renderer = await open([makeTitle('early-bird', 14, 10)]);
  expect(row(renderer).props.accessibilityLabel).toContain('10 of 10');
  const widths = renderer.root
    .findAll((node: { props: { style?: unknown } }) => Array.isArray(node.props.style))
    .flatMap((node: { props: { style: unknown[] } }) => node.props.style.flat())
    .map((style: { width?: unknown } | undefined) => style?.width)
    .filter((width: unknown) => typeof width === 'string');
  expect(widths).toContain('100%');
  expect(widths).not.toContain('140%');
});
