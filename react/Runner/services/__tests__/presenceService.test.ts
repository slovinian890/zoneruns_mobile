type Presence = typeof import('../presenceService');

const mockChannel = {
  state: 'closed',
  on: jest.fn(),
  subscribe: jest.fn(),
  track: jest.fn(),
  untrack: jest.fn(),
  presenceState: jest.fn(),
};
const mockGetChannel = jest.fn((_topic: string) => mockChannel);
jest.mock('../supabase', () => ({ supabase: { channel: (topic: string) => mockGetChannel(topic) } }));
const mockFollowed = new Set(['me', 'maja', 'jan']);
jest.mock('../followedRunners', () => ({
  isFollowedOrMe: (userId: string) => mockFollowed.has(userId),
  refreshFollowedRunners: jest.fn(),
  subscribeToFollowedRunners: jest.fn(),
}));

let presence: Presence;
const song = { name: 'Song', artist: 'Band' } as Parameters<Presence['updateRunningTrack']>[2];
const connect = () => {
  mockChannel.state = 'joined';
  mockChannel.subscribe.mock.calls[0][0]('SUBSCRIBED');
};
const othersAre = (state: object) => {
  mockChannel.presenceState.mockReturnValue(state);
  mockChannel.on.mock.calls[0][2]();
};

beforeEach(() => {
  jest.clearAllMocks();
  mockChannel.state = 'closed';
  mockChannel.on.mockReturnValue(mockChannel);
  jest.isolateModules(() => {
    presence = jest.requireActual('../presenceService');
  });
});

it('shows a run that starts while the app is already watching others', () => {
  presence.subscribeToRunningNow(jest.fn());
  connect();
  expect(mockChannel.track).not.toHaveBeenCalled();
  presence.startTrackingRunning('me');
  expect(mockChannel.track).toHaveBeenCalledWith({ user_id: 'me' });
  expect(mockChannel.subscribe).toHaveBeenCalledTimes(1);
});

it('shows the run again after the connection was lost', () => {
  presence.startTrackingRunning('me');
  expect(mockChannel.track).not.toHaveBeenCalled();
  connect();
  connect();
  expect(mockChannel.track).toHaveBeenCalledTimes(2);
});

it('keeps watching others after the run, and says nothing more about it', () => {
  const listener = jest.fn();
  presence.subscribeToRunningNow(listener);
  connect();
  const run = presence.startTrackingRunning('me');
  presence.stopTrackingRunning(run);
  expect(mockChannel.untrack).toHaveBeenCalledTimes(1);

  mockChannel.track.mockClear();
  presence.updateRunningTrack(run, 'me', song);
  connect();
  expect(mockChannel.track).not.toHaveBeenCalled();

  othersAre({ a: [{ user_id: 'maja', track: song }], b: [{ user_id: 'jan' }], c: [{ user_id: 'stranger' }] });
  expect(listener).toHaveBeenCalledTimes(1);
  expect([...presence.getRunningNow()]).toEqual([
    ['maja', { track: song }],
    ['jan', { track: null }],
  ]);
  othersAre({});
  expect(presence.getRunningNow().size).toBe(0);
});
