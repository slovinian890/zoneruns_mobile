/** The group a runner runs for has to stay known without internet. */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { getMyActiveGroup, setActiveGroup } from '../groupsService';

const owls = { group_id: 'owls', name: 'Night Owls', color: '#6FD6E3' };

let mockIsOnline = true;
let mockActive: typeof owls | null = null;
let mockUserId = 'ana';

jest.mock('../supabase', () => ({
  supabase: {
    rpc: async (name: string, args?: { p_group_id: string | null }) => {
      if (!mockIsOnline) return { data: null, error: { message: 'TypeError: Network request failed' } };
      if (name === 'get_my_active_group') return { data: mockActive ? [mockActive] : [], error: null };
      mockActive = args?.p_group_id ? { ...owls, group_id: args.p_group_id } : null;
      return { data: { success: true }, error: null };
    },
  },
}));
jest.mock('../authService', () => ({ getCurrentUser: async () => ({ id: mockUserId }) }));

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
  await AsyncStorage.clear();
  mockIsOnline = true;
  mockActive = owls;
  mockUserId = 'ana';
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

test('offline, the last known group stays', async () => {
  await getMyActiveGroup();
  mockIsOnline = false;
  expect(await getMyActiveGroup()).toEqual(owls);
});

test('running for yourself is remembered too', async () => {
  await getMyActiveGroup();
  await setActiveGroup(null);
  await settle();
  mockIsOnline = false;
  expect(await getMyActiveGroup()).toBeNull();
});

test('another account on this phone never sees it', async () => {
  await getMyActiveGroup();
  mockUserId = 'bor';
  mockIsOnline = false;
  expect(await getMyActiveGroup()).toBeNull();
});
