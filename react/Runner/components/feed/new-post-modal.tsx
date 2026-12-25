import { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui/button';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Input } from '@/components/ui/input';
import { TouchableOpacity } from '@/components/ui/pressable';
import { ToastHost } from '@/components/ui/toast-host';
import { AuroraColors, Spacing } from '@/constants/theme';
import { createPost } from '@/services/socialService';
import { showError } from '@/services/toast';

const MAX_LENGTH = 280;

interface NewPostModalProps {
  visible: boolean;
  isSignedIn: boolean;
  onClose: () => void;
  onPosted: () => void;
}

/** Writes a text post. What was typed stays when it's closed without posting. */
export function NewPostModal({ visible, isSignedIn, onClose, onPosted }: NewPostModalProps) {
  const [text, setText] = useState('');
  const [isPosting, setIsPosting] = useState(false);

  const post = async () => {
    const content = text.trim();
    if (!content) return;
    if (!isSignedIn) {
      showError('Sign in to post');
      return;
    }
    setIsPosting(true);
    const { success, error } = await createPost({ type: 'social', content });
    setIsPosting(false);
    if (!success) {
      showError('Your post isn’t up yet', error || 'Check your internet and try again.');
      return;
    }
    setText('');
    onClose();
    onPosted();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <ThemedView style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <ThemedText type="h3">New post</ThemedText>
            <TouchableOpacity onPress={onClose} style={styles.closeButton} hitSlop={8}>
              <IconSymbol name="xmark" size={22} color={AuroraColors.text} />
            </TouchableOpacity>
          </View>
          <View style={styles.content}>
            <Input
              value={text}
              onChangeText={setText}
              placeholder="What's new?"
              multiline
              maxLength={MAX_LENGTH}
              autoFocus
              editable={!isPosting}
            />
            <ThemedText type="caption" variant="muted" style={styles.count}>
              {text.length}/{MAX_LENGTH}
            </ThemedText>
            <Button
              label={isPosting ? 'Posting...' : 'Post'}
              onPress={() => void post()}
              disabled={!text.trim() || isPosting}
              loading={isPosting}
            />
          </View>
        </ThemedView>
        <ToastHost />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: AuroraColors.scrim, justifyContent: 'flex-end' },
  sheet: { backgroundColor: AuroraColors.bgElevated, borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginTop: Spacing.sm,
    backgroundColor: AuroraColors.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AuroraColors.border,
  },
  closeButton: { padding: Spacing.xs },
  content: { padding: Spacing.md },
  count: { textAlign: 'right', marginTop: Spacing.xs, marginBottom: Spacing.md },
});
