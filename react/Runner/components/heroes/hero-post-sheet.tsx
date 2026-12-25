import { useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot from 'react-native-view-shot';

import { HeroPostCard, type HeroMoment } from '@/components/heroes/hero-post-card';
import { ThemedText } from '@/components/themed-text';
import { DragDismissSheet } from '@/components/ui/drag-dismiss-sheet';
import { Input } from '@/components/ui/input';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { useExportResolution } from '@/hooks/use-export-resolution';
import { createPost, uploadPostImage } from '@/services/socialService';
import { showError, showSuccess } from '@/services/toast';

const MAX_CARD_WIDTH = 420;

const headline = ({ kind, hero }: HeroMoment) =>
  kind === 'maxed' ? `${hero.name} is at max level` : `You unlocked ${hero.name}`;

/** Uploads the picture and posts it. Throws when either step fails, so nothing half-done is reported as posted. */
async function postPicture(pictureUri: string, title: string, caption: string): Promise<void> {
  const upload = await uploadPostImage(pictureUri);
  if (!upload.success || !upload.url) throw new Error(upload.error ?? 'Upload failed');
  const post = await createPost({
    type: 'photo',
    title,
    content: caption.trim() || undefined,
    image_url: upload.url,
  });
  if (!post.success) throw new Error(post.error ?? 'Post failed');
}

interface HeroPostSheetProps {
  /** What to offer for posting, or null to keep the popup closed. */
  moment: HeroMoment | null;
  onClose: () => void;
}

async function capture(card: ViewShot | null): Promise<string> {
  const pictureUri = await card?.capture?.();
  if (!pictureUri) throw new Error('The card could not be captured');
  return pictureUri;
}

/** Offers to post a new or maxed-out hero to the feed. Dragging it down skips it. */
export function HeroPostSheet({ moment, onClose }: HeroPostSheetProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const cardRef = useRef<ViewShot>(null);
  const { onLayout, captureOptions } = useExportResolution();
  const [caption, setCaption] = useState('');
  const [isPosting, setIsPosting] = useState(false);

  // Remembers the last moment, so the card doesn't vanish while the sheet slides away.
  const [shown, setShown] = useState(moment);
  if (moment && moment !== shown) {
    setShown(moment);
    setCaption('');
  }
  if (!shown) return null;

  const post = async () => {
    Keyboard.dismiss();
    setIsPosting(true);
    try {
      const pictureUri = await capture(cardRef.current);
      await postPicture(pictureUri, headline(shown), caption);
      onClose();
      showSuccess('Posted to Feed');
    } catch (error) {
      console.error('Error posting hero:', error);
      showError(`${shown.hero.name} wasn’t posted`, 'Check your internet and try again.');
    }
    setIsPosting(false);
  };

  return (
    <DragDismissSheet
      visible={moment !== null}
      onClose={onClose}
      contentContainerStyle={[styles.content, { paddingBottom: Spacing.md + insets.bottom }]}
      header={
        // Post lives up here, like on the finish-run popup, so the keyboard never covers it.
        <View style={styles.header}>
          <ThemedText type="h3" style={styles.title}>{headline(shown)}</ThemedText>
          <Pressable
            style={({ pressed }) => [styles.postButton, pressed && styles.postButtonPressed]}
            onPress={post}
            disabled={isPosting}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Post to Feed"
            accessibilityState={{ busy: isPosting }}>
            {/* Stays in place under the spinner, so the button keeps its width. */}
            <ThemedText type="bodyBold" style={[styles.postButtonText, isPosting && styles.hidden]}>Post to Feed</ThemedText>
            {isPosting && <ActivityIndicator color={AuroraColors.onPrimary} style={StyleSheet.absoluteFill} />}
          </Pressable>
        </View>
      }>
      {/* The rounding is out here, so the posted picture itself keeps square corners for the feed to round. */}
      <View style={styles.cardFrame}>
        <ViewShot ref={cardRef} options={captureOptions} onLayout={onLayout}>
          <HeroPostCard moment={shown} width={Math.min(windowWidth - Spacing.md * 2, MAX_CARD_WIDTH)} />
        </ViewShot>
      </View>
      <Input
        value={caption}
        onChangeText={setCaption}
        placeholder="Add a caption (optional)"
        multiline
        maxLength={280}
        editable={!isPosting}
      />
    </DragDismissSheet>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  title: { flex: 1 },
  content: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, gap: Spacing.md },
  cardFrame: { alignSelf: 'center', borderRadius: BorderRadius.large, overflow: 'hidden' },
  postButton: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.primary,
  },
  postButtonPressed: { backgroundColor: AuroraColors.primaryPressed },
  postButtonText: { color: AuroraColors.onPrimary },
  hidden: { opacity: 0 },
});
