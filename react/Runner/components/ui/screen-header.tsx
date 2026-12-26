import { useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';

import { ThemedText } from '@/components/themed-text';
import { tourTarget, type TourTargetId } from '@/components/tour/tour-targets';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { NotificationBadge } from '@/components/ui/notification-badge';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, Spacing } from '@/constants/theme';
import { useHeaderTopPadding } from '@/hooks/use-header-top-padding';
import { useIslandTarget } from '@/hooks/use-island-target';

export interface ScreenHeaderAction {
  icon: IconSymbolName;
  onPress: () => void;
  badge?: number;
  /** VoiceOver label — this button has no visible text, so always pass one. */
  accessibilityLabel: string;
  /** For a button the tour for new runners explains. */
  tourId?: TourTargetId;
}

interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  actions?: ScreenHeaderAction[];
  /** Extra content rendered below the title row (e.g. a SegmentedControl). */
  children?: ReactNode;
  /** Page scroll position. When given, the title melts into the Dynamic Island and the bar clears as the page scrolls. */
  meltWith?: SharedValue<number>;
}

/** How far the page scrolls before the title is gone. */
const TITLE_MELT_DISTANCE = 100;
/** Far enough to carry the action buttons past the top of the screen. */
const ACTIONS_EXIT_DISTANCE = 160;

/** The round glass button used in screen headers. */
export function HeaderIconButton({ icon, onPress, badge, accessibilityLabel, tourId }: ScreenHeaderAction) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      ref={tourId && tourTarget(tourId)}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}>
      <Animated.View
        style={{
          transform: [{ scale: pressed ? 0.92 : 1 }],
          transitionProperty: 'transform',
          transitionDuration: '120ms',
          transitionTimingFunction: 'ease-out',
        }}>
        <View style={styles.iconBtn}>
          <IconSymbol name={icon} size={18} color={AuroraColors.text} />
        </View>
        {/* Outside the button: iconBtn clips to its circle, which would cut a
            two-or-three character count in half. */}
        <NotificationBadge count={badge ?? 0} style={styles.badge} />
      </Animated.View>
    </Pressable>
  );
}

/**
 * The app's one screen-top treatment: big semibold title, optional muted
 * subtitle, round glass icon buttons for actions, and a hairline that fades
 * out instead of a hard divider line.
 */
export function ScreenHeader({ title, subtitle, onBack, actions, children, meltWith }: ScreenHeaderProps) {
  const headerTopPadding = useHeaderTopPadding();
  const island = useIslandTarget();
  const notScrolling = useSharedValue(0);
  const scrollY = meltWith ?? notScrolling;
  const titleWidth = useSharedValue(0);

  const barStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.get(), [TITLE_MELT_DISTANCE * 0.3, TITLE_MELT_DISTANCE * 1.2], [1, 0], Extrapolation.CLAMP),
  }));

  // Leaves with the page, all the way off screen: over the content it would cover fields and catch their taps.
  const actionsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.get(), [0, TITLE_MELT_DISTANCE], [1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: -interpolate(scrollY.get(), [0, ACTIONS_EXIT_DISTANCE], [0, ACTIONS_EXIT_DISTANCE], Extrapolation.CLAMP) }],
  }));

  const titleStyle = useAnimatedStyle(() => {
    const progress = interpolate(scrollY.get(), [0, TITLE_MELT_DISTANCE], [0, 1], Extrapolation.CLAMP);
    const pull = progress * progress;
    return {
      opacity: interpolate(progress, [0.6, 1], [1, 0], Extrapolation.CLAMP),
      transform: [
        { translateX: (island.centerX - Spacing.md - titleWidth.get() / 2) * pull },
        { translateY: (island.centerY - headerTopPadding - TITLE_LINE_HEIGHT / 2) * pull },
        { scale: 1 - 0.8 * pull },
      ],
    };
  });

  // Only when it melts: Reanimated goes through every view with a moving style on
  // every change of the screen, also while a list scrolls.
  const isMelting = meltWith !== undefined;

  return (
    // Once melted, the page shows through here, so only the buttons may take touches.
    <View style={[styles.container, { paddingTop: headerTopPadding }]} pointerEvents={meltWith ? 'box-none' : 'auto'}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFillObject, isMelting && barStyle]}>
        <BlurView intensity={28} tint="dark" style={StyleSheet.absoluteFillObject} />
        <View style={[StyleSheet.absoluteFillObject, styles.barTint]} />
        <LinearGradient
          colors={[AuroraColors.border, 'transparent']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.fade}
        />
      </Animated.View>
      <View style={styles.row} pointerEvents="box-none">
        {onBack && (
          <Pressable
            onPress={onBack}
            hitSlop={8}
            style={styles.backBtn}
            accessibilityRole="button"
            accessibilityLabel="Go back">
            <IconSymbol name="chevron.left" size={22} color={AuroraColors.text} />
          </Pressable>
        )}
        <View style={styles.titleBlock} pointerEvents="none">
          <Animated.View
            style={[styles.titleWrap, isMelting && titleStyle]}
            onLayout={(event: LayoutChangeEvent) => titleWidth.set(event.nativeEvent.layout.width)}>
            <ThemedText style={styles.title} numberOfLines={1}>{title}</ThemedText>
          </Animated.View>
          {subtitle && (
            <ThemedText style={styles.subtitle} variant="muted">
              {subtitle}
            </ThemedText>
          )}
        </View>
        {actions && (
          <Animated.View style={[styles.actions, isMelting && actionsStyle]} pointerEvents="box-none">
            {actions.map((action, i) => <HeaderIconButton key={i} {...action} />)}
          </Animated.View>
        )}
      </View>
      {children}
    </View>
  );
}

const TITLE_LINE_HEIGHT = 34;

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.md,
  },
  barTint: {
    backgroundColor: AuroraColors.headerTint,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    // As tall as the round buttons, so a page without them doesn't sit higher.
    minHeight: 38,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  backBtn: {
    padding: 4,
    marginLeft: -4,
  },
  titleBlock: {
    flex: 1,
    gap: 2,
  },
  // Hugs the text, so the melt can centre the words themselves on the island.
  titleWrap: {
    alignSelf: 'flex-start',
  },
  title: {
    fontSize: 28,
    // Without this the title inherits ThemedText's body lineHeight (22.4) — a
    // box shorter than the font itself, which cuts the tops off the letters.
    lineHeight: TITLE_LINE_HEIGHT,
    fontWeight: '600',
    letterSpacing: -0.4,
    color: AuroraColors.text,
  },
  subtitle: {
    fontVariant: ['tabular-nums'],
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: AuroraColors.border,
    borderTopColor: AuroraColors.highlight,
    // No blur of its own: it already sits on the header's.
    backgroundColor: AuroraColors.surfaceStrong,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
  },
  fade: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth * 2,
  },
});
