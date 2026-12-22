import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Modal, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';

interface DragDismissSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Stays pinned above the scrolling content, and above the keyboard. */
  header: ReactNode;
  children: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
}

/** How far (as a share of the sheet's height) a drag has to be heading for release to close it. */
const DISMISS_FRACTION = 0.4;

/** Extra distance a flick would still travel after the finger lifts, so a short fast swipe closes too. */
function projectMomentum(velocity: number): number {
  'worklet';
  const decelerationRate = 0.998;
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * How much of the sheet the Android keyboard covers. An edge-to-edge Modal
 * isn't resized for the keyboard, so without this a focused input stays hidden
 * behind it. iOS handles this itself via automaticallyAdjustKeyboardInsets.
 */
function useAndroidKeyboardOverlap(): number {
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

/**
 * A bottom sheet with no close button: it's closed by dragging it down, from
 * the header at any time or from the content once that's scrolled to the top.
 * The Android back button and screen readers (which can't drag) close it too.
 */
export function DragDismissSheet({ visible, onClose, ...content }: DragDismissSheetProps) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* A separate component so the drag position lives and dies with the
          Modal's contents — reopening always starts from a fresh, un-dragged sheet. */}
      <SheetContent onClose={onClose} {...content} />
    </Modal>
  );
}

function SheetContent({ onClose, header, children, contentContainerStyle }: Omit<DragDismissSheetProps, 'visible'>) {
  const translateY = useSharedValue(0);
  const dragStartY = useSharedValue(0);
  const sheetHeight = useSharedValue(0);
  const headerHeight = useSharedValue(0);
  const scrollY = useSharedValue(0);
  const canDrag = useSharedValue(false);
  const startedOnContent = useSharedValue(false);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const keyboardOverlap = useAndroidKeyboardOverlap();

  // Callers pass inline arrows, so going through a ref keeps the gesture from
  // being rebuilt (and an in-flight drag dropped) on every parent render.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  const close = useCallback(() => onCloseRef.current(), []);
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
                if (finished && isClosing) scheduleOnRN(close);
              },
            ),
          );
        }),
    [
      canDrag,
      close,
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

  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.get() }] }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(translateY.get(), [0, Math.max(1, sheetHeight.get())], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    // Gestures inside a Modal need their own root — it's a separate native window on Android.
    <GestureHandlerRootView style={styles.root}>
      <Animated.View style={[styles.backdrop, backdropStyle]} />
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[styles.sheet, sheetStyle]}
          onLayout={(event) => sheetHeight.set(event.nativeEvent.layout.height)}
          onAccessibilityEscape={close}>
          <View onLayout={(event) => headerHeight.set(event.nativeEvent.layout.height)}>
            <View
              style={styles.handleArea}
              accessible
              accessibilityRole="button"
              accessibilityLabel="Close"
              accessibilityActions={[{ name: 'activate' }]}
              onAccessibilityAction={close}>
              <View style={styles.handle} />
            </View>
            {header}
          </View>

          <GestureDetector gesture={nativeScroll}>
            <Animated.ScrollView
              ref={scrollRef}
              onScroll={onScroll}
              scrollEventThrottle={16}
              // Shrinking the view (not padding its content) is what makes Android scroll the focused input into sight.
              style={[styles.scrollArea, { marginBottom: keyboardOverlap }]}
              contentContainerStyle={contentContainerStyle}
              showsVerticalScrollIndicator={false}
              bounces={false}
              overScrollMode="never"
              automaticallyAdjustKeyboardInsets
              keyboardDismissMode="on-drag"
              keyboardShouldPersistTaps="handled">
              {children}
            </Animated.ScrollView>
          </GestureDetector>
        </Animated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
  },
  sheet: {
    backgroundColor: AuroraColors.surfaceSolid,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    // A real height, not a maxHeight: the scroll area's flex: 1 needs a
    // definite parent height or it collapses to ~0 and only the header shows.
    height: '85%',
  },
  handleArea: {
    alignItems: 'center',
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xs,
  },
  handle: {
    width: 40,
    height: 5,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.textFaint,
  },
  scrollArea: {
    flex: 1,
  },
});
