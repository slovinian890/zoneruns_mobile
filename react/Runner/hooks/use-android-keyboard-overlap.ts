import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * How much of a bottom sheet the Android keyboard covers. An edge-to-edge
 * Modal isn't resized for the keyboard, so without this whatever sits at the
 * bottom of it stays hidden behind the keys. Always 0 on iOS, which has its own
 * ways to handle this (KeyboardAvoidingView, automaticallyAdjustKeyboardInsets).
 *
 * Call it from a component rendered inside the Modal, so it starts from 0 each
 * time the sheet opens.
 */
export function useAndroidKeyboardOverlap(): number {
  const insets = useSafeAreaInsets();
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const shown = Keyboard.addListener('keyboardDidShow', (event) => setKeyboardHeight(event.endCoordinates.height));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);

  // The reported height leaves out the navigation bar, which the sheet extends behind.
  return keyboardHeight > 0 ? keyboardHeight + insets.bottom : 0;
}
