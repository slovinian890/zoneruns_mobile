import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';
import {
  FlatList,
  StyleSheet,
  useWindowDimensions,
  View,
  type FlatListProps,
  type LayoutChangeEvent,
  type ScrollViewProps,
  type StyleProp,
  type ViewProps,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';

interface MeltContextValue {
  scrollY: SharedValue<number>;
  /** Distance from the top of the scroll view to the line content melts into. */
  edge: number;
  /** The most of an item's height that melts — the rest of a taller item scrolls away normally first. */
  maxRange: number;
}

const MeltContext = createContext<MeltContextValue | null>(null);
/** A section's own offset, so an item nested inside it still knows where it is in the scroll content. */
const SectionOffsetContext = createContext<SharedValue<number> | null>(null);

/** Share of the screen's height. A card this tall can be read whole before it melts, so only a taller one goes under the clock first. */
const SCROLL_VIEW_RANGE = 0.65;
// Lists are scrolled all day, so only the last sliver of a card melts and it stays readable until then.
const LIST_RANGE = 130;

/**
 * Shrinks an item towards the middle of the edge as it scrolls past, as if it
 * were being drawn in. Scaling by exactly the part that's left keeps the top of
 * the item pinned to the edge instead of sliding under the status bar.
 */
function useMelt() {
  const melt = useContext(MeltContext);
  const sectionOffset = useContext(SectionOffsetContext);
  const reducedMotion = useReducedMotion();
  const y = useSharedValue(0);
  const height = useSharedValue(0);

  const onLayout = (event: LayoutChangeEvent) => {
    y.set(event.nativeEvent.layout.y);
    height.set(event.nativeEvent.layout.height);
  };

  const style = useAnimatedStyle(() => {
    const itemHeight = height.get();
    if (!melt || reducedMotion || itemHeight === 0) return { opacity: 1, transform: [{ scaleX: 1 }, { scaleY: 1 }] };

    const bottom = (sectionOffset?.get() ?? 0) + y.get() + itemHeight;
    const remaining = (bottom - melt.scrollY.get() - melt.edge) / Math.min(itemHeight, melt.maxRange);
    const left = Math.min(1, Math.max(0, remaining));
    const melted = 1 - left;
    return {
      opacity: 1 - melted * melted * melted,
      transform: [{ scaleX: Math.max(0.01, 1 - 0.9 * Math.pow(melted, 1.4)) }, { scaleY: Math.max(0.01, left) }],
    };
  });

  return { onLayout, style };
}

interface MeltScrollViewProps extends Omit<ScrollViewProps, 'onScroll'> {
  scrollY: SharedValue<number>;
  edge?: number;
}

/** A ScrollView whose `MeltItem`s melt into its top edge. The caller owns `scrollY` so it can drive other things too. */
export function MeltScrollView({ scrollY, edge = 0, children, ...rest }: MeltScrollViewProps) {
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.set(event.contentOffset.y);
  });
  const { height } = useWindowDimensions();
  const melt = useMemo(() => ({ scrollY, edge, maxRange: height * SCROLL_VIEW_RANGE }), [scrollY, edge, height]);

  // The caller's value outlives this view (e.g. behind a loading state), but a new one always starts at the top.
  useEffect(() => {
    scrollY.set(0);
  }, [scrollY]);

  return (
    <MeltContext.Provider value={melt}>
      <Animated.ScrollView {...rest} onScroll={onScroll} scrollEventThrottle={16}>
        {children}
      </Animated.ScrollView>
    </MeltContext.Provider>
  );
}

interface MeltBlockProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Groups `MeltItem`s. Must be a direct child of the MeltScrollView. */
export function MeltSection({ children, style }: MeltBlockProps) {
  const offset = useSharedValue(0);
  return (
    <SectionOffsetContext.Provider value={offset}>
      <View style={style} onLayout={(event) => offset.set(event.nativeEvent.layout.y)}>
        {children}
      </View>
    </SectionOffsetContext.Provider>
  );
}

/** One piece of content that melts on its own. A direct child of a MeltScrollView or MeltSection. */
export function MeltItem({ children, style }: MeltBlockProps) {
  const melt = useMelt();
  return (
    <Animated.View style={[style, styles.origin, melt.style]} onLayout={melt.onLayout}>
      {children}
    </Animated.View>
  );
}

function MeltCell({ style, onLayout, ...rest }: ViewProps) {
  const melt = useMelt();
  return (
    <Animated.View
      {...rest}
      style={[style, styles.origin, melt.style]}
      onLayout={(event) => {
        melt.onLayout(event);
        // The list virtualizes from this measurement, so it still has to get it.
        onLayout?.(event);
      }}
    />
  );
}

// Reanimated's own Animated.FlatList replaces CellRendererComponent, which is what this needs to set.
const AnimatedFlatList = Animated.createAnimatedComponent(FlatList<unknown>);

/** Drop-in FlatList whose rows melt into the top edge as they scroll away. */
export function MeltList<ItemT>(props: Omit<FlatListProps<ItemT>, 'onScroll' | 'CellRendererComponent'>) {
  const scrollY = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollY.set(event.contentOffset.y);
  });
  const melt = useMemo(() => ({ scrollY, edge: 0, maxRange: LIST_RANGE }), [scrollY]);

  return (
    <MeltContext.Provider value={melt}>
      <AnimatedFlatList
        {...(props as FlatListProps<unknown>)}
        CellRendererComponent={MeltCell}
        onScroll={onScroll}
        scrollEventThrottle={16}
      />
    </MeltContext.Provider>
  );
}

const styles = StyleSheet.create({
  origin: {
    transformOrigin: '50% 100%',
  },
});
