import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from '@/services/haptics';
import Animated, { useAnimatedStyle, useDerivedValue, useSharedValue, withSpring } from 'react-native-reanimated';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';

import { ThemedText } from '@/components/themed-text';
import { NotificationBadge } from '@/components/ui/notification-badge';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, Shadows, Spacing } from '@/constants/theme';

const TAB_COLOR = '#B4B4BA';
const SELECTED_TAB_COLOR = '#FFFFFF';

/** Height of the bar itself, not counting the safe-area inset below it — screens pad their scroll content by this + inset. */
export const TAB_BAR_HEIGHT = 64;

function TabButton({
  label,
  icon,
  badge,
  color,
  isSelected,
  onPress,
}: {
  label: string;
  icon: React.ReactNode;
  badge?: number | string;
  color: string;
  isSelected: boolean;
  onPress: () => void;
}) {
  const [pressed, setPressed] = useState(false);

  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={styles.button}
      hitSlop={4}
      accessibilityRole="tab"
      accessibilityState={{ selected: isSelected }}
      accessibilityLabel={badge ? `${label}, ${badge} new` : label}>
      <Animated.View
        style={{
          alignItems: 'center',
          gap: 4,
          transform: [{ scale: pressed ? 0.9 : 1 }],
          transitionProperty: 'transform',
          transitionDuration: '120ms',
          transitionTimingFunction: 'ease-out',
        }}>
        <View style={styles.iconWrap}>
          {icon}
          <NotificationBadge count={badge ?? 0} style={styles.badge} />
        </View>
        <ThemedText type="caption" style={[styles.label, isSelected && styles.selectedLabel]} lightColor={color} darkColor={color}>
          {label}
        </ThemedText>
      </Animated.View>
    </Pressable>
  );
}

const PILL_WIDTH = 58;
const PILL_HEIGHT = 32;
/** Centre of the tab icons, measured from the top of the bar. */
const PILL_CENTER_Y = 23;

/**
 * The light pill behind the selected icon. Its two edges move at different
 * speeds, so it stretches like a drop of liquid towards the new tab and then
 * pulls itself back into shape.
 */
function LiquidPill({ slotWidth, index }: { slotWidth: number; index: number }) {
  const center = slotWidth * (index + 0.5);
  const left = useSharedValue(center - PILL_WIDTH / 2);
  const right = useSharedValue(center + PILL_WIDTH / 2);
  const previous = useRef({ index, slotWidth });

  useEffect(() => {
    const from = previous.current;
    previous.current = { index, slotWidth };
    const nextLeft = center - PILL_WIDTH / 2;
    const nextRight = center + PILL_WIDTH / 2;

    if (from.slotWidth !== slotWidth) {
      left.set(nextLeft);
      right.set(nextRight);
      return;
    }
    if (from.index === index) return;

    const lead = { duration: 240, dampingRatio: 0.9 };
    const trail = { duration: 420, dampingRatio: 0.75 };
    const movingRight = index > from.index;
    left.set(withSpring(nextLeft, movingRight ? trail : lead));
    right.set(withSpring(nextRight, movingRight ? lead : trail));
  }, [center, index, left, right, slotWidth]);

  const shape = useDerivedValue(() => {
    const width = Math.max(PILL_WIDTH * 0.7, right.get() - left.get());
    // Same amount of liquid: the further it stretches, the thinner it gets.
    const stretch = Math.max(0, width - PILL_WIDTH);
    return { left: left.get(), width, thickness: 1 - Math.min(0.5, stretch / 220) };
  });

  // Two round ends and a middle that are only moved and scaled. Changing the size
  // of one pill would lay the screen out again on every frame of a tab switch.
  const startStyle = useAnimatedStyle(() => {
    const { left: x, thickness } = shape.get();
    return { transform: [{ translateX: x + (PILL_HEIGHT * (thickness - 1)) / 2 }, { scale: thickness }] };
  });
  const endStyle = useAnimatedStyle(() => {
    const { left: x, width, thickness } = shape.get();
    return { transform: [{ translateX: x + width - (PILL_HEIGHT * (thickness + 1)) / 2 }, { scale: thickness }] };
  });
  const middleStyle = useAnimatedStyle(() => {
    const { left: x, width, thickness } = shape.get();
    const length = width - PILL_HEIGHT * thickness;
    return {
      transform: [
        { translateX: x + width / 2 - PILL_WIDTH / 2 },
        { scaleX: length / PILL_WIDTH },
        { scaleY: thickness },
      ],
    };
  });

  return (
    <View pointerEvents="none" style={styles.pill}>
      <Animated.View style={[styles.pillEnd, startStyle]} />
      <Animated.View style={[styles.pillMiddle, middleStyle]} />
      <Animated.View style={[styles.pillEnd, endStyle]} />
    </View>
  );
}

/**
 * Floating tab bar — replaces React Navigation's stock bottom bar.
 * Screens scroll behind it (TAB_BAR_HEIGHT + bottom inset of clearance is
 * their job to add to contentContainerStyle).
 */
export function FloatingTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const [barWidth, setBarWidth] = useState(0);

  // Expo Router's `href: null` (hide-from-tab-bar) only takes effect
  // through its own default tab bar; a fully custom one like this has
  // to replicate the check. By the time it reaches here `href` itself
  // is already stripped, so check the side effect it leaves instead.
  const visibleRoutes = state.routes.filter((route) => {
    const itemStyle = descriptors[route.key].options.tabBarItemStyle as { display?: string } | undefined;
    return itemStyle?.display !== 'none';
  });
  const activeKey = state.routes[state.index].key;
  const barStyle = StyleSheet.flatten(descriptors[activeKey].options.tabBarStyle) as { display?: string } | undefined;
  const activeIndex = visibleRoutes.findIndex((route) => route.key === activeKey);

  if (barStyle?.display === 'none') return null;

  return (
    <View style={[styles.wrap, { bottom: insets.bottom + Spacing.sm }]} pointerEvents="box-none">
      <View
        style={[styles.bar, Shadows.floating]}
        onLayout={(event) => setBarWidth(event.nativeEvent.layout.width - BAR_BORDER * 2)}>
        {barWidth > 0 && activeIndex >= 0 && (
          <LiquidPill slotWidth={barWidth / visibleRoutes.length} index={activeIndex} />
        )}
        {visibleRoutes.map((route) => {
          const { options } = descriptors[route.key];
          const focused = route.key === activeKey;
          const label = (options.title ?? route.name) as string;
          const color = focused ? SELECTED_TAB_COLOR : TAB_COLOR;
          const icon = options.tabBarIcon?.({ focused, color, size: 24 });

          return (
            <TabButton
              key={route.key}
              label={label}
              icon={icon}
              badge={options.tabBarBadge}
              color={color}
              isSelected={focused}
              onPress={() => {
                const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
                if (!focused && !event.defaultPrevented) {
                  navigation.navigate(route.name);
                }
              }}
            />
          );
        })}
      </View>
    </View>
  );
}

const BAR_BORDER = 1;

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 12,
    right: 12,
  },
  bar: {
    flexDirection: 'row',
    height: TAB_BAR_HEIGHT,
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: BAR_BORDER,
    borderColor: AuroraColors.border,
    borderTopColor: AuroraColors.highlight,
    // Solid, so the writing stays readable whatever scrolls behind the bar.
    backgroundColor: AuroraColors.chrome,
  },
  button: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -10,
  },
  pill: {
    position: 'absolute',
    left: 0,
    top: PILL_CENTER_Y - PILL_HEIGHT / 2,
  },
  pillEnd: {
    position: 'absolute',
    width: PILL_HEIGHT,
    height: PILL_HEIGHT,
    borderRadius: PILL_HEIGHT / 2,
    backgroundColor: AuroraColors.chromeRaised,
  },
  pillMiddle: {
    position: 'absolute',
    width: PILL_WIDTH,
    height: PILL_HEIGHT,
    backgroundColor: AuroraColors.chromeRaised,
  },
  label: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '500',
  },
  selectedLabel: {
    fontWeight: '700',
  },
});
