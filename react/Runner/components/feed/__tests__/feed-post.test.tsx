import { TextInput } from 'react-native';

import { FeedPost, type FeedPostActions } from '@/components/feed/feed-post';
import { TouchableOpacity } from '@/components/ui/pressable';
import type { PostWithAuthor } from '@/services/supabase';

const { act, create } = jest.requireActual('react-test-renderer');

let mockCardRenders = 0;
jest.mock('@/components/ui/glass-card', () => {
  const { View } = jest.requireActual('react-native');
  return {
    GlassCard: ({ children }: { children: React.ReactNode }) => {
      mockCardRenders++;
      return <View>{children}</View>;
    },
  };
});
jest.mock('@/components/feed/run-post-card', () => ({ RunPostCard: () => null }));
jest.mock('@/components/moderation-actions', () => ({ showModerationMenu: jest.fn() }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));
jest.mock('@/components/runner-look', () => ({ RunnerAvatar: () => null, RunnerName: () => null }));
jest.mock('@/components/run/run-row', () => ({ formatDuration: String }));
jest.mock('@/services/runsService', () => ({ intervalToSeconds: () => 0 }));
jest.mock('expo-image', () => ({ Image: () => null }));

const post = { id: 'p1', user_id: 'u1', content: 'Hello', created_at: '', profiles: null } as unknown as PostWithAuthor;

const makeActions = (): jest.Mocked<Omit<FeedPostActions, 'drafts'>> & Pick<FeedPostActions, 'drafts'> => ({
  openRun: jest.fn(),
  openRunner: jest.fn(),
  react: jest.fn(),
  toggleComments: jest.fn(),
  sendComment: jest.fn(),
  hideRunner: jest.fn(),
  drafts: new Map(),
});

const draw = (actions: FeedPostActions, commentsOpen: boolean, postedAgo = '1h ago') => (
  <FeedPost post={post} postedAgo={postedAgo} myId="me" commentsOpen={commentsOpen} comments={undefined} actions={actions} />
);

describe('FeedPost', () => {
  let tree: ReturnType<typeof create>;
  beforeEach(() => {
    mockCardRenders = 0;
  });
  afterEach(() => act(() => tree.unmount()));

  it('is not drawn again when the list asks for it with nothing changed', () => {
    const actions = makeActions();
    act(() => void (tree = create(draw(actions, false))));
    act(() => tree.update(draw(actions, false)));
    expect(mockCardRenders).toBe(1);
    act(() => tree.update(draw(actions, false, '2h ago')));
    expect(mockCardRenders).toBe(2);
  });

  it('does not draw the post again while a comment is typed, and keeps the text of a closed thread', () => {
    const actions = makeActions();
    act(() => void (tree = create(draw(actions, true))));
    act(() => tree.root.findByType(TextInput).props.onChangeText('Nice'));
    expect(mockCardRenders).toBe(1);

    act(() => tree.update(draw(actions, false)));
    act(() => tree.update(draw(actions, true)));
    expect(tree.root.findByType(TextInput).props.value).toBe('Nice');
  });

  it('empties the field only when the comment was sent', async () => {
    const actions = makeActions();
    actions.sendComment.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    act(() => void (tree = create(draw(actions, true))));
    act(() => tree.root.findByType(TextInput).props.onChangeText(' Nice '));
    const send = () => act(async () => tree.root.findAllByType(TouchableOpacity).at(-1)!.props.onPress());

    await send();
    expect(actions.sendComment).toHaveBeenCalledWith('p1', 'Nice');
    expect(tree.root.findByType(TextInput).props.value).toBe(' Nice ');
    await send();
    expect(tree.root.findByType(TextInput).props.value).toBe('');
  });
});
