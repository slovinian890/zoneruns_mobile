import * as Sharing from 'expo-sharing';
import { useRef, useState } from 'react';
import { Alert, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot from 'react-native-view-shot';

import { PillButton } from '@/components/profile/pill-button';
import { formatTiles, ShareProfileCard } from '@/components/profile/share-profile-card';
import { ThemedText } from '@/components/themed-text';
import { DragDismissSheet } from '@/components/ui/drag-dismiss-sheet';
import { BorderRadius, Spacing } from '@/constants/theme';
import { useExportResolution } from '@/hooks/use-export-resolution';
import type { ProfileCard } from '@/services/profileCardService';
import { createPost, uploadPostImage } from '@/services/socialService';

const MAX_CARD_WIDTH = 420;

/** Uploads the picture and posts it. Throws when either step fails, so nothing half-done is reported as posted. */
async function postPicture(pictureUri: string, { tiles }: ProfileCard): Promise<void> {
  const upload = await uploadPostImage(pictureUri);
  if (!upload.success || !upload.url) throw new Error(upload.error ?? 'Upload failed');
  const post = await createPost({
    type: 'photo',
    title: tiles > 0 ? `I hold ${formatTiles(tiles)}` : 'My ZoneRuns profile',
    image_url: upload.url,
  });
  if (!post.success) throw new Error(post.error ?? 'Post failed');
}

interface ShareProfileSheetProps {
  visible: boolean;
  card: ProfileCard | null;
  onClose: () => void;
}

/** Shows the profile as a picture, to send to other apps or post to the feed. */
export function ShareProfileSheet({ visible, card, onClose }: ShareProfileSheetProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const cardRef = useRef<ViewShot>(null);
  const { onLayout, captureOptions } = useExportResolution();
  const [busyWith, setBusyWith] = useState<'share' | 'post' | null>(null);

  if (!card) return null;

  const capture = async (): Promise<string> => {
    const pictureUri = await cardRef.current?.capture?.();
    if (!pictureUri) throw new Error('The card could not be captured');
    return pictureUri;
  };

  const share = async () => {
    setBusyWith('share');
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Sharing isn’t available', 'This device can’t share pictures.');
        return;
      }
      await Sharing.shareAsync(await capture(), { mimeType: 'image/png', dialogTitle: 'Share your profile' });
    } catch (error) {
      console.error('Error sharing profile:', error);
      Alert.alert('Your profile wasn’t shared', 'Try again.');
    } finally {
      setBusyWith(null);
    }
  };

  const post = async () => {
    setBusyWith('post');
    try {
      await postPicture(await capture(), card);
      // Closes only after OK: on iOS a message can't open while a popup is closing.
      Alert.alert('Posted', 'Your profile is on the feed.', [{ text: 'OK', onPress: onClose }]);
    } catch (error) {
      console.error('Error posting profile:', error);
      Alert.alert('Your profile wasn’t posted', 'Check your connection and try again.');
    } finally {
      setBusyWith(null);
    }
  };

  return (
    <DragDismissSheet
      visible={visible}
      onClose={onClose}
      contentContainerStyle={[styles.content, { paddingBottom: Spacing.md + insets.bottom }]}
      header={
        <View style={styles.header}>
          <ThemedText type="h3" accessibilityRole="header" style={styles.title}>Share your profile</ThemedText>
          <PillButton label="Share" busy={busyWith === 'share'} disabled={busyWith === 'post'} onPress={share} />
          <PillButton
            label="Post"
            tone="light"
            accessibilityLabel="Post to feed"
            busy={busyWith === 'post'}
            disabled={busyWith === 'share'}
            onPress={post}
          />
        </View>
      }>
      {/* The rounding is out here, so the picture itself keeps square corners. */}
      <View style={styles.cardFrame}>
        <ViewShot ref={cardRef} options={captureOptions} onLayout={onLayout}>
          <ShareProfileCard card={card} width={Math.min(windowWidth - Spacing.md * 2, MAX_CARD_WIDTH)} />
        </ViewShot>
      </View>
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
  content: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm },
  cardFrame: { alignSelf: 'center', borderRadius: BorderRadius.large, overflow: 'hidden' },
});
