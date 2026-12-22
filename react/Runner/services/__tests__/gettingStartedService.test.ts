import AsyncStorage from '@react-native-async-storage/async-storage';

import { dismissGettingStarted, getGettingStarted } from '../gettingStartedService';

jest.mock('../authService', () => ({ getCurrentUser: jest.fn(async () => ({ id: 'me' })) }));

// Row counts (or an error) per table, as the head/count queries would return them.
const mockTables: Record<string, { count: number | null; error: object | null }> = {};
jest.mock('../supabase', () => ({
  supabase: { from: (table: string) => ({ select: () => ({ eq: async () => mockTables[table] }) }) },
}));

const setCounts = (runs: number, followers: number, groups: number) => {
  mockTables.runs = { count: runs, error: null };
  mockTables.followers = { count: followers, error: null };
  mockTables.group_members = { count: groups, error: null };
};

describe('getGettingStarted', () => {
  beforeEach(() => AsyncStorage.clear());

  it('shows every step to a brand-new user', async () => {
    setCounts(0, 0, 0);
    expect(await getGettingStarted()).toEqual({ hasRun: false, hasFollowed: false, hasGroup: false });
  });

  it('keeps showing progress until the user has both run and followed someone', async () => {
    setCounts(3, 0, 1);
    expect(await getGettingStarted()).toEqual({ hasRun: true, hasFollowed: false, hasGroup: true });
  });

  it('goes away once they have, even without a group', async () => {
    setCounts(1, 1, 0);
    expect(await getGettingStarted()).toBeNull();
  });

  it('stays hidden after being dismissed', async () => {
    setCounts(0, 0, 0);
    await dismissGettingStarted('me');
    expect(await getGettingStarted()).toBeNull();
  });

  it('does not nag about steps it could not check', async () => {
    setCounts(0, 0, 0);
    mockTables.runs = { count: null, error: {} };
    mockTables.followers = { count: null, error: {} };
    expect(await getGettingStarted()).toBeNull();
  });
});
