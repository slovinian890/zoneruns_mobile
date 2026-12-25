import { useState, type ComponentProps } from 'react';
import {
  Pressable as NativePressable,
  TouchableOpacity as NativeTouchableOpacity,
  type GestureResponderEvent,
} from 'react-native';

import { createTapSignal, IconTapContext } from '@/components/ui/icon-tap';

/**
 * React Native's own Pressable and TouchableOpacity, plus one thing: a tap makes
 * the icons inside play their little move. Use these instead of the ones from
 * 'react-native' for anything with an icon in it.
 */
export function Pressable({ onPress, children, ...props }: ComponentProps<typeof NativePressable>) {
  const { taps, handlePress } = useIconTaps(onPress);
  return (
    <NativePressable {...props} onPress={handlePress}>
      {typeof children === 'function' ? (
        (state) => <IconTapContext value={taps}>{children(state)}</IconTapContext>
      ) : (
        <IconTapContext value={taps}>{children}</IconTapContext>
      )}
    </NativePressable>
  );
}

export function TouchableOpacity({ onPress, children, ...props }: ComponentProps<typeof NativeTouchableOpacity>) {
  const { taps, handlePress } = useIconTaps(onPress);
  return (
    <NativeTouchableOpacity {...props} onPress={handlePress}>
      <IconTapContext value={taps}>{children}</IconTapContext>
    </NativeTouchableOpacity>
  );
}

function useIconTaps(onPress: ((event: GestureResponderEvent) => void) | null | undefined) {
  const [taps] = useState(createTapSignal);
  // Without an onPress it isn't a button, and it has to stay that way for React Native.
  const handlePress = onPress
    ? (event: GestureResponderEvent) => {
        taps.send();
        onPress(event);
      }
    : undefined;
  return { taps, handlePress };
}
