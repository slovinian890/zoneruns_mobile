import type { ComponentProps } from 'react';

import { toLiveMessage } from '../live-script';
import { toTilesMessage } from '../tile-data';
import { TileMap } from '../tile-map';
import type { HexCell } from '@/services/supabase';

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

type Props = ComponentProps<typeof TileMap>;

const me = { latitude: 46.05, longitude: 14.5 };
const theirs = { latitude: 46.24, longitude: 14.36 };
const tile = (changes: Partial<HexCell>): HexCell => ({
  hexCol: 1,
  hexRow: 2,
  userId: 'me',
  username: 'me',
  trailColor: '#ff0000',
  hexSkin: null,
  level: 2,
  maxLevel: 3,
  bountyTotal: 0,
  myBounty: 0,
  ownerGroupId: null,
  groupName: null,
  groupColor: null,
  ...changes,
});
const viewer = { userId: 'me', groupId: null };
const props: Props = {
  location: me,
  focus: null,
  tiles: toTilesMessage([], viewer),
  onlyGroups: false,
  picked: [],
  openTile: null,
  heat: null,
  clocks: null,
  live: toLiveMessage(null),
  isOnScreen: true,
  coveredTop: 0,
  coveredBottom: 0,
  onMove: jest.fn(),
  onTap: jest.fn(),
  onRunner: jest.fn(),
};

let map: ReturnType<typeof create>;
const show = (changes: Partial<Props> = {}) =>
  act(async () => {
    const element = <TileMap {...props} {...changes} />;
    if (map) map.update(element);
    else map = create(element);
  });
const webView = () => map.root.find((node: { props: Record<string, unknown> }) => !!node.props.source);
const pageSays = (event: object) =>
  act(async () => webView().props.onMessage({ nativeEvent: { data: JSON.stringify(event) } }));
const sent = (type: string) =>
  mockPostMessage.mock.calls.map(([text]) => JSON.parse(text)).filter((message) => message.type === type);

beforeEach(() => {
  map = undefined;
  jest.clearAllMocks();
});

it('opens around the runner, with the dot there', async () => {
  await show();
  expect(webView().props.source.html).toContain('[46.05,14.5]');
  await pageSays({ type: 'ready' });
  expect(sent('location')).toEqual([{ type: 'location', ...me }]);
  expect(sent('focus')).toEqual([]);
});

it('opens on a territory, while the dot stays at the runner', async () => {
  await show({ focus: theirs });
  expect(webView().props.source.html).toContain('[46.24,14.36]');
  await pageSays({ type: 'ready' });
  expect(sent('location')).toEqual([{ type: 'location', ...me }]);
});

it('moves to a territory when it is already open, without loading the page again', async () => {
  await show();
  await pageSays({ type: 'ready' });
  const { html } = webView().props.source;

  await show({ focus: theirs });
  expect(sent('focus')).toEqual([{ type: 'focus', ...theirs, zoom: 16 }]);
  expect(webView().props.source.html).toBe(html);

  // The runner moving must not pull the map back, and asking again must.
  await show({ focus: theirs, location: { latitude: 46.06, longitude: 14.5 } });
  expect(sent('focus')).toHaveLength(1);
  await show({ focus: { ...theirs } });
  expect(sent('focus')).toHaveLength(2);
});

it('waits for the page before it sends anything', async () => {
  await show();
  await show({ focus: theirs });
  expect(mockPostMessage).not.toHaveBeenCalled();
  await pageSays({ type: 'ready' });
  expect(sent('focus')).toHaveLength(1);
});

it('sends the tiles once, and everything again to a page that starts over', async () => {
  const tiles = toTilesMessage([tile({})], viewer);
  await show({ tiles });
  await pageSays({ type: 'ready' });
  await show({ tiles, coveredBottom: 200 });
  expect(sent('tiles')).toHaveLength(1);

  await act(async () => webView().props.onRenderProcessGone());
  await pageSays({ type: 'ready' });
  expect(sent('tiles')).toHaveLength(2);
});

it('shows and hides how long the tiles have left', async () => {
  await show({ clocks: [[1, 2, 240], [5, 2, 60], [6, 2, 5]] });
  await pageSays({ type: 'ready' });
  await show();
  expect(sent('clocks').map((message) => message.tiles)).toEqual([
    [
      [1, 2, '10 d', '10 days', 'calm'],
      [5, 2, '3 d', '3 days', 'soon'],
      [6, 2, '5 h', '5 hours', 'now'],
    ],
    null,
  ]);
});

it('passes on taps and moves', async () => {
  const onTap = jest.fn();
  const onMove = jest.fn();
  await show({ onTap, onMove });
  await pageSays({ type: 'tap', col: 3, row: 4, isCloseUp: true });
  await pageSays({ type: 'view', minLat: 1, minLng: 2, maxLat: 3, maxLng: 4 });
  expect(onTap).toHaveBeenCalledWith({ col: 3, row: 4 }, true);
  expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ minLat: 1, maxLng: 4 }));
});

it('sends who is running, and says whose photo was tapped', async () => {
  const onRunner = jest.fn();
  const live = toLiveMessage([{ userId: 'ana', name: 'Ana', avatarUrl: null, color: null, tiles: [[1, 2]] }]);
  await show({ live, onRunner });
  await pageSays({ type: 'ready' });
  expect(sent('live')).toEqual([{ type: 'live', runs: [expect.objectContaining({ id: 'ana', name: 'Ana', tiles: [[1, 2]] })] }]);
  await pageSays({ type: 'runner', id: 'ana' });
  expect(onRunner).toHaveBeenCalledWith('ana');
});

describe('toTilesMessage', () => {
  it('sends every owner once, and says which land is yours', () => {
    const message = toTilesMessage(
      [
        tile({}),
        tile({ hexCol: 5, bountyTotal: 30 }),
        tile({ hexCol: 6, userId: 'luka', trailColor: '#00ff00', hexSkin: 'gold' }),
        tile({ hexCol: 7, userId: 'luka', ownerGroupId: 'owls', groupColor: '#0000ff', hexSkin: 'gold' }),
      ],
      viewer,
      new Map([['me', 'You · 2']]),
    );
    expect(message.owners).toEqual([
      { colour: '#ff0000', skin: null, mine: true, group: false, label: 'You · 2' },
      { colour: '#00ff00', skin: 'gold', mine: false, group: false, label: null },
      // A group's land wears the group's colour, never a member's skin.
      { colour: '#0000ff', skin: null, mine: false, group: true, label: null },
    ]);
    expect(message.tiles).toEqual([[1, 2, 0, 2, 0], [5, 2, 0, 2, 30], [6, 2, 1, 2, 0], [7, 2, 2, 2, 0]]);
  });

  it('counts the tiles of the group you run for as yours', () => {
    const message = toTilesMessage([tile({ userId: 'luka', ownerGroupId: 'owls' })], { userId: 'me', groupId: 'owls' });
    expect(message.owners).toEqual([expect.objectContaining({ mine: true, group: true })]);
  });
});
