import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import { CommentThread } from '@/components/feed/comment-thread';
import { describeDuration } from '@/components/feed/run-duration';
import { RunPostCard } from '@/components/feed/run-post-card';
import { showModerationMenu } from '@/components/moderation-actions';
import { RunnerAvatar, RunnerName } from '@/components/runner-look';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { TouchableOpacity } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import type { PostCommentWithAuthor, PostWithAuthor, ReactionKind } from '@/services/supabase';

/** What a post can ask of the feed. Has to stay the same object, or every post is drawn again. */
export interface FeedPostActions {
  openRun: (post: PostWithAuthor) => void;
  openRunner: (userId: string) => void;
  react: (post: PostWithAuthor, kind: ReactionKind) => void;
  toggleComments: (postId: string) => void;
  /** Comments that were typed but not sent, by post id, so closing a thread doesn't lose them. */
  drafts: Map<string, string>;
  /** Resolves to whether it was sent. */
  sendComment: (postId: string, text: string) => Promise<boolean>;
  /** Takes everything of a runner who was just blocked off the screen. */
  hideRunner: (userId: string) => void;
}

interface FeedPostProps {
  post: PostWithAuthor;
  /** "6h ago". Comes from outside, because a post that didn't change isn't drawn again by itself. */
  postedAgo: string;
  myId: string | null;
  commentsOpen: boolean;
  /** Undefined while they're closed or loading. */
  comments: PostCommentWithAuthor[] | undefined;
  actions: FeedPostActions;
}

/** One post in the feed. The list calls for all of its posts again on every bit of scrolling, so this only draws when something in it changed. */
export const FeedPost = memo(function FeedPost({ post, postedAgo, myId, commentsOpen, comments, actions }: FeedPostProps) {
  const isOwn = post.user_id === myId;
  const author = post.profiles;
  const openMenu = () =>
    showModerationMenu(
      { contentType: 'post', reportedUserId: post.user_id, contentId: post.id },
      author?.display_name || author?.username || 'this runner',
      () => actions.hideRunner(post.user_id),
    );
  const thread = commentsOpen && <CommentThread postId={post.id} myId={myId} comments={comments} actions={actions} />;

  if (post.runs) {
    return (
      <RunPostCard
        post={post}
        postedAgo={postedAgo}
        duration={describeDuration(post.runs.duration)}
        isOwn={isOwn}
        commentsOpen={commentsOpen}
        onOpenRun={() => actions.openRun(post)}
        onOpenAuthor={() => actions.openRunner(post.user_id)}
        onReact={(kind) => actions.react(post, kind)}
        onToggleComments={() => actions.toggleComments(post.id)}
        onOpenMenu={isOwn ? undefined : openMenu}>
        {thread}
      </RunPostCard>
    );
  }

  return (
    <GlassCard style={styles.card}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.author} onPress={() => actions.openRunner(post.user_id)} activeOpacity={0.7}>
          <RunnerAvatar userId={post.user_id} uri={author?.avatar_url} size={40} />
          <View style={styles.authorText}>
            <RunnerName userId={post.user_id} type="bodyBold">
              {author?.display_name || author?.username || 'Unknown'}
            </RunnerName>
            <ThemedText type="caption" variant="muted">
              {postedAgo}
            </ThemedText>
          </View>
        </TouchableOpacity>
        {!isOwn && (
          <TouchableOpacity
            onPress={openMenu}
            hitSlop={10}
            style={styles.menuButton}
            accessibilityRole="button"
            accessibilityLabel="Report or block">
            <IconSymbol name="ellipsis" size={18} color={AuroraColors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {post.content && (
        <ThemedText type="body" style={styles.content}>
          {post.content}
        </ThemedText>
      )}

      {/* For example a monthly overview from Analytics. */}
      {post.image_url && (
        <View style={styles.pictureFrame}>
          <Image source={{ uri: post.image_url }} style={styles.picture} contentFit="contain" />
        </View>
      )}

      <View style={styles.actions}>
        <TouchableOpacity style={styles.action} onPress={() => actions.react(post, post.my_reaction ?? 'fire')} activeOpacity={0.7}>
          <IconSymbol
            name={post.is_liked ? 'heart.fill' : 'heart'}
            size={20}
            color={post.is_liked ? AuroraColors.primary : AuroraColors.textMuted}
          />
          <ThemedText type="bodySmall" variant={post.is_liked ? 'primary' : 'muted'}>
            {post.likes_count || ''}
          </ThemedText>
        </TouchableOpacity>
        <TouchableOpacity style={styles.action} onPress={() => actions.toggleComments(post.id)} activeOpacity={0.7}>
          <IconSymbol name="bubble.left" size={20} color={commentsOpen ? AuroraColors.primary : AuroraColors.textMuted} />
          <ThemedText type="bodySmall" variant={commentsOpen ? 'primary' : 'muted'}>
            {post.comments_count || ''}
          </ThemedText>
        </TouchableOpacity>
      </View>

      {thread}
    </GlassCard>
  );
});

const styles = StyleSheet.create({
  card: { marginBottom: Spacing.md },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: Spacing.sm },
  author: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  authorText: { flex: 1 },
  menuButton: { padding: Spacing.xs, marginLeft: 'auto' },
  content: { marginBottom: Spacing.sm },
  pictureFrame: {
    width: '100%',
    aspectRatio: 0.8,
    borderRadius: BorderRadius.small,
    overflow: 'hidden',
    marginBottom: Spacing.sm,
  },
  picture: { width: '100%', height: '100%' },
  actions: {
    flexDirection: 'row',
    paddingTop: Spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AuroraColors.border,
    gap: Spacing.lg,
  },
  action: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingVertical: 4 },
});
