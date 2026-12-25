import { useCallback, useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react';
import { BackHandler, Platform, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { useFocusEffect } from 'expo-router';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  ReduceMotion,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { useDragToDismiss } from '@/hooks/use-drag-to-dismiss';

const AnimatedBlurView = Animated.createAnimatedComponent(BlurView);

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const ENTER_MS = 300;
const EXIT_MS = 180;
const BACKDROP_BLUR = 40;
const MAX_WIDTH = 520;

export interface BottomSheetHandle {
  /** Slides it away, then calls onClosed. */
  close: () => void;
}

interface BottomSheetProps {
  ref?: Ref<BottomSheetHandle>;
  /** The sheet has left the screen. Unmount it here. */
  onClosed: () => void;
  children: ReactNode;
  /** Stays in place while the content scrolls, such as a close button. */
  overlay?: ReactNode;
  /** Blurs the screen behind it. On Android the screen behind has to do that itself. */
  blurBehind?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
}

/**
 * A bottom sheet as tall as what's in it. Unlike DragDismissSheet it's part of
 * the screen it's on and not a window of its own, so another screen, such as
 * the Premium popup, can open above it. Mount it to open it, as the last thing
 * on the screen. Dragging it down, a tap next to it and Android's back button
 * close it.
 */
export function BottomSheet({ ref, onClosed, children, overlay, blurBehind = false, contentContainerStyle }: BottomSheetProps) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  // 0 is below the screen, 1 is open. A drag moves translateY on top of that.
  const progress = useSharedValue(0);

  const onClosedRef = useRef(onClosed);
  useEffect(() => {
    onClosedRef.current = onClosed;
  }, [onClosed]);
  const isClosing = useRef(false);
  const isClosed = useRef(false);
  // Once only: pressing back during a drag would otherwise close the screen below as well.
  const closed = useCallback(() => {
    if (isClosed.current) return;
    isClosed.current = true;
    onClosedRef.current();
  }, []);
  const { translateY, sheetHeight, scrollRef, onScroll, nativeScroll, pan } = useDragToDismiss(closed);

  const close = useCallback(() => {
    if (isClosing.current) return;
    isClosing.current = true;
    progress.set(
      withTiming(0, { duration: EXIT_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.Never }, () => {
        scheduleOnRN(closed);
      }),
    );
  }, [closed, progress]);
  useImperativeHandle(ref, () => ({ close }), [close]);

  // Not while another screen is on top, because back is then meant for that one.
  useFocusEffect(
    useCallback(() => {
      const backPress = BackHandler.addEventListener('hardwareBackPress', () => {
        close();
        return true;
      });
      return () => backPress.remove();
    }, [close]),
  );

  const onSheetLayout = (height: number) => {
    const isFirst = sheetHeight.get() === 0;
    sheetHeight.set(height);
    // It can only start from just below the screen once its height is known.
    // With Reduce Motion it fades in where it is (sheetStyle), so the timing itself always runs.
    if (isFirst) progress.set(withTiming(1, { duration: ENTER_MS, easing: EASE_OUT, reduceMotion: ReduceMotion.Never }));
  };

  const sheetStyle = useAnimatedStyle(() => {
    const height = sheetHeight.get();
    const below = reducedMotion ? 0 : (1 - progress.get()) * height;
    return {
      opacity: height === 0 ? 0 : reducedMotion ? progress.get() : 1,
      transform: [{ translateY: below + translateY.get() }],
    };
  });
  const backdropStyle = useAnimatedStyle(() => ({
    opacity: progress.get() * interpolate(translateY.get(), [0, Math.max(1, sheetHeight.get())], [1, 0], Extrapolation.CLAMP),
  }));
  const blurProps = useAnimatedProps(() => ({
    intensity:
      BACKDROP_BLUR * progress.get() * interpolate(translateY.get(), [0, Math.max(1, sheetHeight.get())], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <View style={StyleSheet.absoluteFill}>
      {blurBehind && Platform.OS !== 'android' && <AnimatedBlurView tint="dark" animatedProps={blurProps} style={StyleSheet.absoluteFill} />}
      <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} />
      {/* Screen readers close it with the handle. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} importantForAccessibility="no" />
      <View style={styles.place} pointerEvents="box-none">
        <GestureDetector gesture={pan}>
          <Animated.View
            style={[styles.sheet, { maxHeight: windowHeight - insets.top - Spacing.sm }, sheetStyle]}
            onLayout={({ nativeEvent }) => onSheetLayout(nativeEvent.layout.height)}
            accessibilityViewIsModal
            onAccessibilityEscape={close}>
            <GestureDetector gesture={nativeScroll}>
              <Animated.ScrollView
                ref={scrollRef}
                onScroll={onScroll}
                scrollEventThrottle={16}
                style={styles.scroll}
                contentContainerStyle={contentContainerStyle}
                showsVerticalScrollIndicator={false}
                bounces={false}
                overScrollMode="never">
                {children}
              </Animated.ScrollView>
            </GestureDetector>
            <View
              style={styles.handleArea}
              accessible
              accessibilityRole="button"
              accessibilityLabel="Close"
              accessibilityActions={[{ name: 'activate' }]}
              onAccessibilityAction={close}>
              <View style={styles.handle} />
            </View>
            {overlay}
          </Animated.View>
        </GestureDetector>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  place: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  sheet: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    overflow: 'hidden',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: AuroraColors.surfaceSolid,
  },
  // As tall as its content, until that no longer fits.
  scroll: { flexGrow: 0, flexShrink: 1 },
  // On top of the content, which may be a picture that reaches the edge.
  handleArea: { position: 'absolute', top: 0, alignSelf: 'center', paddingTop: Spacing.sm, paddingBottom: Spacing.xs, paddingHorizontal: Spacing.md },
  handle: { width: 40, height: 5, borderRadius: BorderRadius.full, backgroundColor: 'rgba(255, 255, 255, 0.45)' },
});
