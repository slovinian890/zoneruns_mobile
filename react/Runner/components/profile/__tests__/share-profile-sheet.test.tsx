import * as Sharing from 'expo-sharing';

import { ShareProfileSheet } from '../share-profile-sheet';
import type { ProfileCard } from '@/services/profileCardService';
import { createPost, uploadPostImage } from '@/services/socialService';
import { showError, showSuccess } from '@/services/toast';

jest.mock('@/services/toast', () => ({ showError: jest.fn(), showInfo: jest.fn(), showSuccess: jest.fn(), getToast: () => null, subscribeToToasts: () => () => {} }));
const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;

jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null, getAchievementIconName: () => 'star.fill' }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('@/services/socialService', () => ({ createPost: jest.fn(), uploadPostImage: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ui/drag-dismiss-sheet', () => ({
  DragDismissSheet: ({ visible, header, children }: { visible: boolean; header: unknown; children: unknown }) =>
    visible ? [header, children] : null,
}));
jest.mock('react-native-view-shot', () => {
  const { useImperativeHandle } = jest.requireActual('react');
  const ViewShot = ({ ref, children }: { ref: unknown; children: unknown }) => {
    useImperativeHandle(ref, () => ({ capture: async () => 'file:///profile.png' }));
    return children;
  };
  return { __esModule: true, default: ViewShot };
});

const card = {
  username: 'maja',
  display_name: 'Maja',
  location: 'Ljubljana',
  trail_color: '#E91E63',
  hex_skin: 'solid',
  banner_theme: 'plain',
  tiles: 1342,
  cells: [[1, 1, 2]],
  hero: { id: 'h1', slug: 'angel', name: 'Angel', rarity: 'common', tier: 2 },
} as unknown as ProfileCard;

const onClose = jest.fn();
let sheet: ReactTestRenderer;
const open = (shown: ProfileCard | null = card) =>
  act(async () => { sheet = create(<ShareProfileSheet visible card={shown} onClose={onClose} />); });
const press = (label: string) => act(async () => sheet.root.findAllByProps({ accessibilityLabel: label })[0].props.onPress());

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.mocked(Sharing.isAvailableAsync).mockResolvedValue(true);
  jest.mocked(uploadPostImage).mockResolvedValue({ success: true, url: 'https://example.com/p.png' });
  jest.mocked(createPost).mockResolvedValue({ success: true });
});

it('shows tiles and name, and never where the runner lives', async () => {
  await open();
  const picture = JSON.stringify(sheet.toJSON());
  expect(picture).toContain('1,342 tiles');
  expect(picture).toContain('Maja');
  expect(picture).not.toContain('Ljubljana');
});

it('also draws a picture without a hero or tiles', async () => {
  await open({ ...card, hero: null, tiles: 0, cells: [] });
  expect(JSON.stringify(sheet.toJSON())).toContain('Maja');
});

it('hands the picture to other apps without posting it', async () => {
  await open();
  await press('Share');
  expect(Sharing.shareAsync).toHaveBeenCalledWith('file:///profile.png', expect.anything());
  expect(createPost).not.toHaveBeenCalled();
});

it('posts the picture and closes', async () => {
  await open();
  await press('Post to feed');
  expect(createPost).toHaveBeenCalledWith({ type: 'photo', title: 'I hold 1,342 tiles', image_url: 'https://example.com/p.png' });
  expect(showSuccess).toHaveBeenCalledWith('Posted to Feed');
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('stays open when the picture does not upload', async () => {
  jest.mocked(uploadPostImage).mockResolvedValue({ success: false, error: 'offline' });
  await open();
  await press('Post to feed');
  expect(createPost).not.toHaveBeenCalled();
  expect(showError).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});
