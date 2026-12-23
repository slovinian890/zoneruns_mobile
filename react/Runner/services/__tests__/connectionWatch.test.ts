import NetInfo from '@react-native-community/netinfo';
import { LOST_AFTER_MS, watchConnection } from '../connectionWatch';

jest.mock('@react-native-community/netinfo', () => ({
  __esModule: true,
  default: { addEventListener: jest.fn() },
}));

const unsubscribe = jest.fn();
let emit: (isConnected: boolean | null, isInternetReachable: boolean | null) => void;

function watch() {
  const onChange = jest.fn();
  const subscription = watchConnection(onChange);
  return { onChange, subscription };
}

beforeEach(() => {
  jest.useFakeTimers();
  unsubscribe.mockClear();
  (NetInfo.addEventListener as jest.Mock).mockImplementation((listener) => {
    emit = (isConnected, isInternetReachable) => listener({ isConnected, isInternetReachable });
    return unsubscribe;
  });
});
afterEach(() => jest.useRealTimers());

it('reports a lost connection once, then its return', () => {
  const { onChange } = watch();
  emit(true, true);
  emit(false, false);
  emit(false, false);
  jest.advanceTimersByTime(LOST_AFTER_MS);
  expect(onChange.mock.calls).toEqual([[false]]);
  emit(true, null); // connected again, but not known to work yet
  expect(onChange).toHaveBeenCalledTimes(1);
  emit(true, true);
  expect(onChange.mock.calls).toEqual([[false], [true]]);
});

it('counts signal without working internet as lost', () => {
  const { onChange } = watch();
  emit(true, true);
  emit(true, false);
  jest.advanceTimersByTime(LOST_AFTER_MS);
  expect(onChange).toHaveBeenCalledWith(false);
});

it('ignores a short dropout', () => {
  const { onChange } = watch();
  emit(true, true);
  emit(false, false);
  jest.advanceTimersByTime(LOST_AFTER_MS - 1);
  emit(true, true);
  jest.advanceTimersByTime(LOST_AFTER_MS * 2);
  expect(onChange).not.toHaveBeenCalled();
});

it('does not pause a run that was started offline', () => {
  const { onChange } = watch();
  emit(false, false);
  jest.advanceTimersByTime(LOST_AFTER_MS * 2);
  expect(onChange).not.toHaveBeenCalled();
});

it('stays quiet after being removed', () => {
  const { onChange, subscription } = watch();
  emit(true, true);
  emit(false, false);
  subscription.remove();
  jest.advanceTimersByTime(LOST_AFTER_MS * 2);
  expect(onChange).not.toHaveBeenCalled();
  expect(unsubscribe).toHaveBeenCalled();
});
