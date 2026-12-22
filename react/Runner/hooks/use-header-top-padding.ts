import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Spacing } from '@/constants/theme';

/**
 * Top padding for any header that sits at the very top of the screen: clears
 * the device's status bar / notch / Dynamic Island, then adds breathing room
 * so the title never looks jammed against it. Use this instead of a fixed
 * number — the inset ranges from ~20 to ~62pt depending on the phone.
 */
export function useHeaderTopPadding() {
  const insets = useSafeAreaInsets();
  return insets.top + Spacing.md;
}
