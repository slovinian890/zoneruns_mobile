import HexBattleMap, { type HexBattleMapProps } from '../hex-battle-map';
import { Colors } from '@/constants/theme';

const { act, create } = jest.requireActual('react-test-renderer');

const mockPostMessage = jest.fn();
jest.mock('react-native-webview', () => {
  const { useImperativeHandle } = jest.requireActual('react');
  const WebView = ({ ref }: { ref: unknown }) => {
    useImperativeHandle(ref, () => ({ postMessage: mockPostMessage }));
    return null;
  };
  return { WebView };
});

const me = { latitude: 46.05, longitude: 14.5 };
const theirs = { latitude: 46.24, longitude: 14.36 };
const props: HexBattleMapProps = {
  location: me,
  colors: Colors.dark,
  myUserId: 'me',
  myGroupId: null,
  cells: [],
  selected: [],
  onHexTap: () => {},
};

let map: ReturnType<typeof create>;
const show = (changes: Partial<HexBattleMapProps> = {}) =>
  act(async () => {
    const element = <HexBattleMap {...props} {...changes} />;
    if (map) map.update(element);
    else map = create(element);
  });
const webView = () => map.root.find((node: { props: Record<string, unknown> }) => !!node.props.source);
const pageIsReady = () =>
  act(async () => webView().props.onMessage({ nativeEvent: { data: JSON.stringify({ type: 'ready' }) } }));
const sent = (type: string) =>
  mockPostMessage.mock.calls.map(([text]) => JSON.parse(text)).filter((message) => message.type === type);

beforeEach(() => {
  map = undefined;
  jest.clearAllMocks();
});

it('opens around the runner, with the dot there', async () => {
  await show();
  expect(webView().props.source.html).toContain('center:[46.05,14.5]');
  await pageIsReady();
  expect(sent('loc')).toEqual([{ type: 'loc', lat: 46.05, lng: 14.5 }]);
  expect(sent('focus')).toEqual([]);
});

it('opens on a territory, while the dot stays at the runner', async () => {
  await show({ focus: theirs });
  expect(webView().props.source.html).toContain('center:[46.24,14.36]');
  await pageIsReady();
  expect(sent('loc')).toEqual([{ type: 'loc', lat: 46.05, lng: 14.5 }]);
});

it('moves to a territory when it is already open, without loading the page again', async () => {
  await show();
  await pageIsReady();
  const { html } = webView().props.source;

  await show({ focus: theirs });
  expect(sent('focus')).toEqual([{ type: 'focus', lat: 46.24, lng: 14.36 }]);
  expect(webView().props.source.html).toBe(html);

  // The runner moving must not pull the map back, and asking again must.
  await show({ focus: theirs, location: { latitude: 46.06, longitude: 14.5 } });
  expect(sent('focus')).toHaveLength(1);
  await show({ focus: { ...theirs } });
  expect(sent('focus')).toHaveLength(2);
});

it('moves once the page has loaded when the territory changed before that', async () => {
  await show();
  await show({ focus: theirs });
  expect(sent('focus')).toEqual([]);
  await pageIsReady();
  expect(sent('focus')).toHaveLength(1);
});

it('shows a territory without a GPS fix, and adds the dot later', async () => {
  await show({ location: null, focus: theirs });
  await pageIsReady();
  expect(sent('loc')).toEqual([]);
  await show({ location: me, focus: theirs });
  expect(sent('loc')).toHaveLength(1);
});
