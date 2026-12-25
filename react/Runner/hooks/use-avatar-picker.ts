import { useState } from 'react';
import { Alert } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import * as Haptics from '@/services/haptics';
import { uploadAvatar } from '@/services/profileService';
import { showError, showInfo } from '@/services/toast';
import { whileBusy } from '@/services/whileBusy';

type PhotoSource = 'camera' | 'library';

const PERMISSION_TEXT: Record<PhotoSource, string> = {
  camera: 'Please allow camera access to take a picture.',
  library: 'Please allow access to your photo library to add a profile picture.',
};

const SQUARE_PHOTO: ImagePicker.ImagePickerOptions = {
  mediaTypes: ['images'],
  allowsEditing: true,
  aspect: [1, 1],
  quality: 0.8,
};

async function pickPhoto(source: PhotoSource): Promise<ImagePicker.ImagePickerAsset | null> {
  const isCamera = source === 'camera';
  const { granted } = isCamera
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!granted) {
    showInfo('Permission needed', PERMISSION_TEXT[source]);
    return null;
  }
  const result = isCamera
    ? await ImagePicker.launchCameraAsync(SQUARE_PHOTO)
    : await ImagePicker.launchImageLibraryAsync(SQUARE_PHOTO);
  return result.canceled ? null : (result.assets[0] ?? null);
}

/** Lets the runner take or choose a new profile photo and uploads it. `onChanged` gets its address. */
export function useAvatarPicker(onChanged: (url: string) => void) {
  const [uploading, setUploading] = useState(false);

  const pickAndUpload = async (source: PhotoSource) => {
    const photo = await pickPhoto(source);
    if (!photo) return;
    // The photo's own type: Android's crop screen often saves a PNG, also when the original was a JPEG.
    const result = await whileBusy(setUploading, () => uploadAvatar(photo.uri, photo.mimeType));
    if (!result.success || !result.url) {
      showError('Photo not saved', 'Check your internet and try again.');
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onChanged(result.url);
  };

  const change = async (source: PhotoSource) => {
    try {
      await pickAndUpload(source);
    } catch (error) {
      console.error('Error changing the profile photo:', error);
      showError('Photo not saved', 'Try again in a moment.');
    }
  };

  const choose = () => {
    Alert.alert('Profile picture', 'Choose an option', [
      { text: 'Camera', onPress: () => void change('camera') },
      { text: 'Gallery', onPress: () => void change('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  return { uploading, choose };
}
