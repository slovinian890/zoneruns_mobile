import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Keyboard } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import type Animated from 'react-native-reanimated';
import { scrollTo, useAnimatedRef, useAnimatedScrollHandler, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

/** How far (as a share of the sheet's height) a drag has to be heading for release to close it. */
const DISMISS_FRACTION = 0.4;

/** Extra distance a flick would still travel after the finger lifts, so a short fast swipe closes too. */
function projectMomentum(velocity: number): number {
  'worklet';
  const decelerationRate = 0.998;
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Lets a sheet be dragged down to close it: from its header at any time, or
 * from its content once that's scrolled to the top. `onDismissed` runs when the
 * sheet has left the screen.
 */
export function useDragToDismiss(onDismissed: () => void) {
  const translateY = useSharedValue(0);
  const dragStartY = useSharedValue(0);
  const sheetHeight = useSharedValue(0);
  const headerHeight = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const canDrag = useSharedValue(false);
  const startedOnContent = useSharedValue(false);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();

  // Callers pass inline arrows, so going through a ref keeps the gesture from
  // being rebuilt (and an in-flight drag dropped) on every parent render.
  const onDismissedRef = useRef(onDismissed);
  useEffect(() => {
    onDismissedRef.current = onDismissed;
  }, [onDismissed]);
  const dismissed = useCallback(() => onDismissedRef.current(), []);
  const dismissKeyboard = useCallback(() => Keyboard.dismiss(), []);

  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.set(event.contentOffset.y);
  });

  const nativeScroll = useMemo(() => Gesture.Native(), []);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        // Downward only: an upward swipe fails this straight away and is left to the ScrollView.
        .activeOffsetY(10)
        .failOffsetY(-10)
        .simultaneousWithExternalGesture(nativeScroll)
        .onBegin((event) => {
          // Decided once per touch, so scrolling back up to the top can't
          // run on into closing the sheet by accident.
          startedOnContent.set(event.y > headerHeight.get());
          canDrag.set(!startedOnContent.get() || scrollY.get() <= 0);
        })
        .onStart((event) => {
          dragStartY.set(translateY.get() - event.translationY);
        })
        .onUpdate((event) => {
          if (!canDrag.get()) return;
          const next = Math.max(0, dragStartY.get() + event.translationY);
          translateY.set(next);
          // Both gestures see this touch, so hold the content still while it's the sheet that's moving.
          if (next > 0 && startedOnContent.get()) scrollTo(scrollRef, 0, 0, false);
        })
        .onEnd((event, success) => {
          if (!canDrag.get()) return;
          const height = sheetHeight.get();
          const isClosing =
            success && translateY.get() + projectMomentum(event.velocityY) > height * DISMISS_FRACTION;
          if (isClosing) scheduleOnRN(dismissKeyboard);
          translateY.set(
            withSpring(
              isClosing ? height : 0,
              { duration: 300, dampingRatio: 1, velocity: event.velocityY, overshootClamping: true },
              (finished) => {
                if (finished && isClosing) scheduleOnRN(dismissed);
              },
            ),
          );
        }),
    [
      canDrag,
      dismissed,
      dismissKeyboard,
      dragStartY,
      headerHeight,
      nativeScroll,
      scrollRef,
      scrollY,
      sheetHeight,
      startedOnContent,
      translateY,
    ],
  );

  return { translateY, sheetHeight, headerHeight, scrollRef, onScroll, nativeScroll, pan };
}
