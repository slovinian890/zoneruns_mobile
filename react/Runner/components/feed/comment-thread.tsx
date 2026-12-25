import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import type { FeedPostActions } from '@/components/feed/feed-post';
import { showModerationMenu } from '@/components/moderation-actions';
import { RunnerAvatar, RunnerName } from '@/components/runner-look';
import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Input } from '@/components/ui/input';
import { TouchableOpacity } from '@/components/ui/pressable';
import { AuroraColors, Spacing } from '@/constants/theme';
import { formatTimeAgo } from '@/services/formatTimeAgo';
import type { PostCommentWithAuthor } from '@/services/supabase';

interface CommentThreadProps {
  postId: string;
  myId: string | null;
  /** Undefined while they're loading. */
  comments: PostCommentWithAuthor[] | undefined;
  actions: FeedPostActions;
}

/** The comments under a post and the field for a new one. Typing only draws this again, not the feed. */
export function CommentThread({ postId, myId, comments, actions }: CommentThreadProps) {
  const [text, setText] = useState(actions.drafts.get(postId) ?? '');
  const [isSending, setIsSending] = useState(false);
  const canSend = !!text.trim() && !isSending;

  const type = (typed: string) => {
    setText(typed);
    actions.drafts.set(postId, typed);
  };

  const send = async () => {
    if (!canSend) return;
    setIsSending(true);
    const isSent = await actions.sendComment(postId, text.trim());
    setIsSending(false);
    if (isSent) type('');
  };

  return (
    <View style={styles.section}>
      {comments && comments.length > 0 && (
        <View style={styles.list}>
          {comments.map((comment) => (
            <Comment key={comment.id} comment={comment} isOwn={comment.user_id === myId} actions={actions} />
          ))}
        </View>
      )}

      <View style={styles.inputRow}>
        <View style={styles.inputWrap}>
          <Input
            value={text}
            onChangeText={type}
            placeholder="Add a comment..."
            multiline
            editable={!isSending}
            style={styles.input}
          />
        </View>
        <TouchableOpacity
          onPress={() => void send()}
          disabled={!canSend}
          style={[styles.sendButton, !canSend && styles.sendButtonDisabled]}
          activeOpacity={0.7}>
          <IconSymbol name="arrow.up.circle.fill" size={32} color={AuroraColors.primary} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

function Comment({ comment, isOwn, actions }: { comment: PostCommentWithAuthor; isOwn: boolean; actions: FeedPostActions }) {
  const { id, user_id: userId, profiles: author } = comment;
  const name = author?.display_name || author?.username;
  const openMenu = () =>
    showModerationMenu({ contentType: 'comment', reportedUserId: userId, contentId: id }, name || 'this runner', () =>
      actions.hideRunner(userId),
    );

  return (
    <View style={styles.comment}>
      <TouchableOpacity
        style={styles.commentRow}
        onPress={() => actions.openRunner(userId)}
        onLongPress={isOwn ? undefined : openMenu}
        activeOpacity={0.7}>
        <RunnerAvatar userId={userId} uri={author?.avatar_url} size={28} />
        <View style={styles.commentContent}>
          <RunnerName userId={userId} type="bodySmall" variant="primary">
            {name || 'Unknown'}
          </RunnerName>
          <ThemedText type="bodySmall" style={styles.commentText}>
            {comment.content}
          </ThemedText>
          <ThemedText type="caption" variant="muted">
            {formatTimeAgo(comment.created_at)}
          </ThemedText>
        </View>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginTop: Spacing.sm,
    paddingTop: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AuroraColors.border,
  },
  list: { marginBottom: Spacing.sm },
  comment: { marginBottom: Spacing.sm },
  commentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.xs },
  commentContent: { flex: 1 },
  commentText: { marginTop: 2, marginBottom: 2 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.xs },
  inputWrap: { flex: 1 },
  input: { maxHeight: 100, fontFamily: Platform.select({ ios: 'SF Pro Text', default: undefined }) },
  sendButton: { paddingBottom: Spacing.xs },
  sendButtonDisabled: { opacity: 0.5 },
});
