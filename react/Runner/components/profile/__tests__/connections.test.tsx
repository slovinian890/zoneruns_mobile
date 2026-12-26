import { FlatList } from 'react-native';

import ConnectionsScreen from '@/app/connections';
import { useFollowedRunners } from '@/hooks/use-followed-runners';
import { followUser, getFollowers, getFollowing } from '@/services/socialService';
import type { Profile } from '@/services/supabase';
import { showError } from '@/services/toast';

const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;

const mockRouter = { back: jest.fn(), push: jest.fn() };
const mockMarkSeen = jest.fn();
let mockList: string | undefined;

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ list: mockList }),
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 50, bottom: 20, left: 0, right: 0 }) }));
jest.mock('@/components/ambient-background', () => ({ useAmbientVariant: jest.fn() }));
jest.mock('@/components/notification-badges-provider', () => ({ useNotificationBadges: () => ({ markFollowersSeen: mockMarkSeen }) }));
jest.mock('@/components/runner-look', () => ({
  RunnerAvatar: () => null,
  RunnerName: ({ children }: { children: string }) => jest.requireActual('react').createElement('Name', null, children),
}));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));
jest.mock('@/hooks/use-followed-runners', () => ({ useFollowedRunners: jest.fn() }));
jest.mock('@/services/followedRunners', () => ({ refreshFollowedRunners: jest.fn() }));
jest.mock('@/services/authService', () => ({ getCurrentUser: jest.fn(async () => ({ id: 'me' })) }));
jest.mock('@/services/socialService', () => ({ followUser: jest.fn(), getFollowers: jest.fn(), getFollowing: jest.fn() }));
jest.mock('@/services/toast', () => ({ showError: jest.fn() }));

const runner = (id: string) => ({ id, username: id, display_name: id.toUpperCase(), avatar_url: null }) as Profile;
const answer = (people: Profile[], count = people.length) => ({ data: people, count, page: 1, limit: 50, hasMore: people.length < count });
const failed = { ...answer([]), error: 'offline' };

const mockFollowers = jest.mocked(getFollowers);
const mockFollowing = jest.mocked(getFollowing);
const mockFollow = jest.mocked(followUser);

let screen: ReactTestRenderer;
const open = async (list?: string) => {
  mockList = list;
  await act(async () => {
    screen = create(<ConnectionsScreen />);
  });
};
const names = () => screen.root.findAllByType('Name').map((name: { props: { children: string } }) => name.props.children);
const has = (text: string) => screen.root.findAll((node: any) => node.props.children === text).length > 0;
const button = (label: string) =>
  screen.root.findAll((node: any) => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useFollowedRunners).mockReturnValue(new Set(['ana']));
  mockFollowers.mockResolvedValue(answer([runner('ana'), runner('luka')]));
  mockFollowing.mockResolvedValue(answer([runner('ana')]));
  mockFollow.mockResolvedValue({ success: true });
});
afterEach(() => act(() => screen.unmount()));

it('opens on the list that was tapped', async () => {
  await open('following');
  expect(names()).toEqual(['ANA']);
  expect(mockMarkSeen).not.toHaveBeenCalled();
  act(() => screen.unmount());

  await open('followers');
  expect(names()).toEqual(['ANA', 'LUKA']);
  expect(has('Followers 2')).toBe(true);
  expect(has('Following 1')).toBe(true);
  expect(mockMarkSeen).toHaveBeenCalled();
});

it('offers to follow back only the followers they don’t follow', async () => {
  await open('followers');
  expect(button('Follow ANA back')).toBeUndefined();
  await act(async () => button('Follow LUKA back').props.onPress());
  expect(mockFollow).toHaveBeenCalledWith('luka');
  expect(mockFollowing).toHaveBeenCalledTimes(2);
  expect(showError).not.toHaveBeenCalled();

  mockFollow.mockResolvedValue({ success: false, error: 'No internet' });
  await act(async () => button('Follow LUKA back').props.onPress());
  expect(showError).toHaveBeenCalledWith('You don’t follow them yet', 'No internet');
});

it('offers nothing before it knows whom they follow', async () => {
  jest.mocked(useFollowedRunners).mockReturnValue(null);
  await open('followers');
  expect(button('Follow LUKA back')).toBeUndefined();
});

it('opens a runner', async () => {
  await open('following');
  await act(async () => screen.root.findAll((node: any) => node.props.title === 'ANA')[0].props.onPress());
  expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/user-profile', params: { userId: 'ana' } });
});

it('loads everyone while scrolling, and then stops', async () => {
  const crowd = Array.from({ length: 70 }, (_, i) => runner(`r${i}`));
  mockFollowers.mockImplementation(async (_, { limit = 20 } = {}) => answer(crowd.slice(0, limit), 70));
  await open('followers');
  const list = () => screen.root.findByType(FlatList).props;
  expect(list().data).toHaveLength(50);
  await act(async () => list().onEndReached());
  expect(list().data).toHaveLength(70);
  await act(async () => list().onEndReached());
  expect(mockFollowers).toHaveBeenCalledTimes(2);
});

it('says when a list is empty, or could not be loaded', async () => {
  mockFollowing.mockResolvedValue(answer([]));
  await open('following');
  expect(has('You don’t follow anyone yet')).toBe(true);
  act(() => screen.unmount());

  mockFollowers.mockResolvedValue(failed);
  await open('followers');
  expect(has('Couldn’t load this list')).toBe(true);
  mockFollowers.mockResolvedValue(answer([runner('luka')]));
  await act(async () => button('Try again').props.onPress());
  expect(names()).toEqual(['LUKA']);
});
