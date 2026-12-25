import { useToday } from '@/hooks/use-today';

jest.mock('@/services/runsService', () => ({
  localDateYmd: (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
}));

const { act, create } = jest.requireActual('react-test-renderer');

let shown: string[] = [];
function Day() {
  shown.push(useToday());
  return null;
}

beforeEach(() => {
  shown = [];
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

it('moves on to the next day at midnight, and again the night after', () => {
  jest.setSystemTime(new Date(2026, 11, 30, 23, 59, 50));
  let screen: ReturnType<typeof create>;
  act(() => {
    screen = create(<Day />);
  });
  expect(shown.at(-1)).toBe('2026-12-30');
  act(() => jest.advanceTimersByTime(12_000));
  expect(shown.at(-1)).toBe('2026-12-31');
  act(() => jest.advanceTimersByTime(24 * 3600 * 1000));
  expect(shown.at(-1)).toBe('2027-1-1');
  act(() => screen.unmount());
  expect(jest.getTimerCount()).toBe(0);
});
