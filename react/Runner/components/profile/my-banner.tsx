import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TileBanner } from '@/components/profile/tile-banner';
import { HeaderIconButton, type ScreenHeaderAction } from '@/components/ui/screen-header';
import { AuroraColors, Spacing } from '@/constants/theme';
import type { ProfileCard } from '@/services/profileCardService';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

interface MyBannerProps {
  card: Pick<ProfileCard, 'cells' | 'trail_color' | 'hex_skin' | 'banner_theme'>;
  width: number;
  height: number;
  scrollY: SharedValue<number>;
  leftAction: ScreenHeaderAction;
  rightActions: ScreenHeaderAction[];
  /** Whatever stands on the banner. */
  children?: ReactNode;
}

/** The top of the own profile: the runner's tiles up to the edge of the screen, with the buttons on them. */
export function MyBanner({ card, width, height, scrollY, leftAction, rightActions, children }: MyBannerProps) {
  const insets = useSafeAreaInsets();

  // Pulling the page down stretches the banner up to the edge, instead of opening a gap above it.
  const stretchStyle = useAnimatedStyle(() => {
    const pulled = Math.max(0, -scrollY.get());
    return { transform: [{ translateY: -pulled / 2 }, { scale: 1 + pulled / height }] };
  });

  // Gone before they'd cross the clock.
  const buttonsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(scrollY.get(), [10, 45], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <View style={{ height }}>
      <Animated.View style={[StyleSheet.absoluteFill, stretchStyle]} pointerEvents="none">
        {/* Dark behind the hexes, or the moving background washes them out. */}
        <LinearGradient colors={[AuroraColors.bg, AuroraColors.bg, 'transparent']} locations={[0, 0.4, 1]} style={StyleSheet.absoluteFill} />
        <TileBanner
          tiles={card.cells}
          color={card.trail_color || DEFAULT_TRAIL_COLOR}
          skin={card.hex_skin}
          theme={card.banner_theme}
          width={width}
          height={height}
        />
      </Animated.View>
      {children}
      <Animated.View style={[styles.buttons, { top: insets.top + 8 }, buttonsStyle]} pointerEvents="box-none">
        <HeaderIconButton {...leftAction} />
        <View style={styles.right}>
          {rightActions.map((action) => (
            <HeaderIconButton key={action.icon} {...action} />
          ))}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  buttons: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  right: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
});
