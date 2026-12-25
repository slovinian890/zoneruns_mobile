import { useCallback, useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  ReduceMotion,
  SlideOutDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type EntryAnimationsValues,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import { AuroraColors, BorderRadius, Shadows, Spacing } from '@/constants/theme';

const CLOSE_DISTANCE = 60;
const CLOSE_VELOCITY = 600;
const SLIDE_IN = { duration: 240, easing: Easing.bezier(0.23, 1, 0.32, 1), reduceMotion: ReduceMotion.System };

/**
 * SlideInDown animates to the place the sheet had when it opened. If it got
 * taller on the way, once a price arrived, its buttons stayed behind the tab bar.
 */
function slideIn({ targetHeight }: EntryAnimationsValues) {
  'worklet';
  return {
    initialValues: { transform: [{ translateY: targetHeight }] },
    animations: { transform: [{ translateY: withTiming(0, SLIDE_IN) }] },
  };
}

interface MapSheetProps {
  children: ReactNode;
  onClose: () => void;
  onHeight?: (height: number) => void;
}

/**
 * A low sheet that leaves the map above it visible and usable. Dragging it down
 * closes it. Mount it to open it. It runs on behind the tab bar.
 */
export function MapSheet({ children, onClose, onHeight }: MapSheetProps) {
  const insets = useSafeAreaInsets();
  const dragY = useSharedValue(0);
  const close = useCallback(() => onClose(), [onClose]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY(10)
        .failOffsetY(-10)
        .onUpdate((event) => {
          dragY.set(Math.max(0, event.translationY));
        })
        .onEnd((event) => {
          if (event.translationY > CLOSE_DISTANCE || event.velocityY > CLOSE_VELOCITY) scheduleOnRN(close);
          else dragY.set(withSpring(0, { duration: 300, dampingRatio: 1, velocity: event.velocityY }));
        }),
    [close, dragY],
  );
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.get() }] }));

  return (
    <Animated.View
      style={styles.place}
      entering={slideIn}
      exiting={SlideOutDown.duration(180).reduceMotion(ReduceMotion.System)}
      onLayout={({ nativeEvent }) => onHeight?.(nativeEvent.layout.height)}>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[styles.sheet, { paddingBottom: TAB_BAR_HEIGHT + insets.bottom + Spacing.md }, dragStyle]}
          onAccessibilityEscape={onClose}>
          <View
            style={styles.handleArea}
            accessible
            accessibilityRole="button"
            accessibilityLabel="Close"
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityAction={onClose}>
            <View style={styles.handle} />
          </View>
          {children}
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  sheet: {
    ...Shadows.floating,
    gap: Spacing.sm + 4,
    paddingHorizontal: Spacing.md,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    backgroundColor: AuroraColors.chrome,
  },
  handleArea: { alignItems: 'center', paddingTop: Spacing.sm, paddingBottom: 2 },
  handle: { width: 36, height: 4, borderRadius: BorderRadius.full, backgroundColor: AuroraColors.textFaint },
});
