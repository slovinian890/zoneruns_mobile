import type { ReactNode } from 'react';
import { Modal, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { Extrapolation, interpolate, useAnimatedStyle } from 'react-native-reanimated';

import { ToastHost } from '@/components/ui/toast-host';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { useAndroidKeyboardOverlap } from '@/hooks/use-android-keyboard-overlap';
import { useDragToDismiss } from '@/hooks/use-drag-to-dismiss';

interface DragDismissSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Stays pinned above the scrolling content, and above the keyboard. */
  header: ReactNode;
  children: ReactNode;
  contentContainerStyle?: StyleProp<ViewStyle>;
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
  const { translateY, sheetHeight, headerHeight, scrollRef, onScroll, nativeScroll, pan } = useDragToDismiss(onClose);
  const keyboardOverlap = useAndroidKeyboardOverlap();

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
          onAccessibilityEscape={onClose}>
          <View onLayout={(event) => headerHeight.set(event.nativeEvent.layout.height)}>
            <View
              style={styles.handleArea}
              accessible
              accessibilityRole="button"
              accessibilityLabel="Close"
              accessibilityActions={[{ name: 'activate' }]}
              onAccessibilityAction={onClose}>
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
      <ToastHost />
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
