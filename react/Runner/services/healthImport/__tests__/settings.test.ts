import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  isHealthImportEnabled,
  setHealthImportEnabled,
  getLastCheckedAt,
  setLastCheckedAt,
  clearLastCheckedAt,
} from '../settings';

const USER = 'user-1';

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('isHealthImportEnabled / setHealthImportEnabled', () => {
  it('defaults to false before it has ever been set', async () => {
    expect(await isHealthImportEnabled(USER)).toBe(false);
  });

  it('turns on and stays on', async () => {
    await setHealthImportEnabled(USER, true);
    expect(await isHealthImportEnabled(USER)).toBe(true);
  });

  it('turning off actually clears the flag, not just sets it falsy', async () => {
    await setHealthImportEnabled(USER, true);
    await setHealthImportEnabled(USER, false);
    expect(await isHealthImportEnabled(USER)).toBe(false);
  });

  it('keeps users separate', async () => {
    await setHealthImportEnabled('user-a', true);
    expect(await isHealthImportEnabled('user-a')).toBe(true);
    expect(await isHealthImportEnabled('user-b')).toBe(false);
  });
});

describe('getLastCheckedAt / setLastCheckedAt / clearLastCheckedAt', () => {
  it('is null before anything is stored', async () => {
    expect(await getLastCheckedAt(USER)).toBeNull();
  });

  it('round-trips a stored timestamp', async () => {
    const now = new Date().toISOString();
    await setLastCheckedAt(USER, now);
    expect(await getLastCheckedAt(USER)).toBe(now);
  });

  it('clearLastCheckedAt removes it', async () => {
    await setLastCheckedAt(USER, new Date().toISOString());
    await clearLastCheckedAt(USER);
    expect(await getLastCheckedAt(USER)).toBeNull();
  });
});
