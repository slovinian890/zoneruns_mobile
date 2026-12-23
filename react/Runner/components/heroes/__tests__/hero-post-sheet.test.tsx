import { Alert } from 'react-native';

import type { HeroMoment } from '../hero-post-card';
import { HeroPostSheet } from '../hero-post-sheet';
import { createPost, uploadPostImage } from '@/services/socialService';

// Comes with jest-expo, which doesn't bring its types along.
const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;

jest.mock('@/services/socialService', () => ({ createPost: jest.fn(), uploadPostImage: jest.fn() }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
// The card and the sheet are native drawing and gestures; only the posting is tested here.
jest.mock('../hero-post-card', () => ({ HeroPostCard: () => null }));
jest.mock('@/components/ui/input', () => ({ Input: 'Input' }));
jest.mock('@/components/ui/drag-dismiss-sheet', () => ({
  DragDismissSheet: ({ visible, header, children }: { visible: boolean; header: unknown; children: unknown }) =>
    visible ? [header, children] : null,
}));
jest.mock('react-native-view-shot', () => {
  const { useImperativeHandle } = jest.requireActual('react');
  const ViewShot = ({ ref, children }: { ref: unknown; children: unknown }) => {
    useImperativeHandle(ref, () => ({ capture: async () => 'file:///card.png' }));
    return children;
  };
  return { __esModule: true, default: ViewShot };
});

const maxedPhoenix: HeroMoment = { kind: 'maxed', hero: { slug: 'phoenix', name: 'Phoenix', rarity: 'legendary' } };
const newAngel: HeroMoment = { kind: 'unlocked', hero: { slug: 'angel', name: 'Angel', rarity: 'common' } };

const mockUpload = jest.mocked(uploadPostImage);
const mockCreatePost = jest.mocked(createPost);
const onClose = jest.fn();

async function open(moment: HeroMoment | null): Promise<ReactTestRenderer> {
  let sheet!: ReactTestRenderer;
  await act(async () => {
    sheet = create(<HeroPostSheet moment={moment} onClose={onClose} />);
  });
  return sheet;
}

const input = (sheet: ReactTestRenderer) => sheet.root.findByProps({ placeholder: 'Add a caption (optional)' });
const typeCaption = (sheet: ReactTestRenderer, text: string) => act(async () => input(sheet).props.onChangeText(text));
const pressPost = (sheet: ReactTestRenderer) =>
  act(async () => sheet.root.findAllByProps({ accessibilityLabel: 'Post to Feed' })[0].props.onPress());

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockUpload.mockResolvedValue({ success: true, url: 'https://example.com/card.png' });
  mockCreatePost.mockResolvedValue({ success: true });
});

describe('HeroPostSheet', () => {
  it('stays closed without a moment', async () => {
    expect((await open(null)).toJSON()).toBeNull();
  });

  it('posts the picture of a maxed-out hero with the caption, then closes', async () => {
    const sheet = await open(maxedPhoenix);
    await typeCaption(sheet, '  finally!  ');
    await pressPost(sheet);

    expect(mockUpload).toHaveBeenCalledWith('file:///card.png');
    expect(mockCreatePost).toHaveBeenCalledWith({
      type: 'photo',
      title: 'Phoenix is at max level',
      content: 'finally!',
      image_url: 'https://example.com/card.png',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('posts a new hero without needing a caption', async () => {
    await pressPost(await open(newAngel));
    expect(mockCreatePost).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'You unlocked Angel', content: undefined }),
    );
  });

  it('stays open and creates no post when the picture does not upload', async () => {
    mockUpload.mockResolvedValue({ success: false, error: 'offline' });
    const sheet = await open(maxedPhoenix);
    await typeCaption(sheet, 'finally!');
    await pressPost(sheet);

    expect(mockCreatePost).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(input(sheet).props.value).toBe('finally!');
  });

  it('stays open when the post itself fails', async () => {
    mockCreatePost.mockResolvedValue({ success: false, error: 'offline' });
    await pressPost(await open(maxedPhoenix));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('starts with an empty caption for the next hero', async () => {
    const sheet = await open(newAngel);
    await typeCaption(sheet, 'my first');
    await act(async () => sheet.update(<HeroPostSheet moment={null} onClose={onClose} />));
    await act(async () => sheet.update(<HeroPostSheet moment={maxedPhoenix} onClose={onClose} />));
    expect(input(sheet).props.value).toBe('');
  });
});
