import type { RunSummary } from '@/services/runProgress';

import { WeeksChart } from '../weeks-chart';

const { act, create } = jest.requireActual('react-test-renderer');

jest.mock('@/services/authService', () => ({ getCurrentUser: jest.fn() }));
jest.mock('@/services/haptics', () => ({ selectionAsync: jest.fn() }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));

const TODAY = '2026-12-23';
const run = (id: string, run_date: string, distance_km: number): RunSummary => ({
  id, title: `Run ${id}`, run_date, run_time: null, distance_km, duration: '00:30:00',
});
/** Newest first, as the server gives them. */
const RUNS = [
  run('g', '2026-12-22', 4),
  run('f', '2026-12-20', 6), run('e', '2026-12-19', 3), run('d', '2026-12-18', 2), run('c', '2026-12-16', 5), run('b', '2026-12-14', 7),
];

const onOpenRun = jest.fn();
const onOpenWeek = jest.fn();
let chart: ReturnType<typeof create>;
beforeEach(async () => {
  jest.clearAllMocks();
  await act(async () => {
    chart = create(<WeeksChart runs={RUNS} today={TODAY} onOpenRun={onOpenRun} onOpenWeek={onOpenWeek} />);
  });
});
afterEach(() => act(() => chart.unmount()));

const texts = (): string[] =>
  chart.root.findAll((node: any) => node.type === 'Text').map((node: any) => [node.props.children].flat(9).filter((child) => typeof child === 'string').join(''));
const press = (label: RegExp) =>
  act(async () =>
    chart.root
      .findAll((node: any) => label.test(node.props.accessibilityLabel ?? '') && typeof node.props.onPress === 'function')[0]
      .props.onPress(),
  );

it('lists the three latest runs of a week, and opens the others on their own page', async () => {
  expect(texts().filter((text) => /^Run \w$/.test(text))).toEqual(['Run g']);
  expect(texts().some((text) => text.startsWith('Show '))).toBe(false);

  await press(/^Last week/);
  expect(texts().filter((text) => /^Run \w$/.test(text))).toEqual(['Run f', 'Run e', 'Run d']);
  const others = chart.root.findAll((node: any) => node.props.children === 'Show 2 other runs')[0];
  let button = others;
  while (typeof button.props.onPress !== 'function') button = button.parent;
  await act(async () => button.props.onPress());
  expect(onOpenWeek).toHaveBeenCalledWith('2026-12-14');

  await press(/^Run e/);
  expect(onOpenRun).toHaveBeenCalledWith('e');
});

it('shows every measure of the same week', async () => {
  await press(/^Last week/);
  expect(texts()).toEqual(expect.arrayContaining(['Last week', '5 runs', '23 km', '2:30:00', '6:31', '7 km']));
  const control = chart.root.findAll((node: any) => typeof node.props.onChange === 'function' && node.props.segments)[0];
  await act(async () => control.props.onChange('pace'));
  expect(texts()).toEqual(expect.arrayContaining(['Average pace per week. Higher is faster.', 'Last week', 'Average 6:31 /km']));
});
