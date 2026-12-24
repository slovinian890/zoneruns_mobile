import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { AvatarFrame } from '@/components/ui/avatar-frame';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { AuroraColors } from '@/constants/theme';

export interface AvatarProps {
  uri?: string | null;
  size?: number;
  /** Thin chartreuse ring, pulsing — for someone live-running right now. */
  active?: boolean;
  /** Slug of the photo frame. In lists, use RunnerAvatar, which looks it up. */
  frame?: string | null;
  animatedFrame?: boolean;
}

export function Avatar({ uri, size = 44, active, frame, animatedFrame }: AvatarProps) {
  const inner = active ? size - 4 : size;

  const pulse = useSharedValue(0);
  useEffect(() => {
    if (active) {
      pulse.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) }), -1, true);
    } else {
      pulse.value = 0;
    }
  }, [active, pulse]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: 0.55 + pulse.value * 0.45,
    transform: [{ scale: 1 + pulse.value * 0.08 }],
  }));

  return (
    <Animated.View
      style={[
        styles.ring,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: active ? 2 : 0,
          borderColor: active ? AuroraColors.primary : 'transparent',
        },
        active && pulseStyle,
      ]}>
      {uri ? (
        <Image source={{ uri }} style={{ width: inner, height: inner, borderRadius: inner / 2 }} />
      ) : (
        <View
          style={[
            styles.placeholder,
            { width: inner, height: inner, borderRadius: inner / 2 },
          ]}>
          <IconSymbol name="person.fill" size={inner * 0.5} color={AuroraColors.primary} />
        </View>
      )}
      {frame && <AvatarFrame slug={frame} size={inner} animated={animatedFrame} />}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ring: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeholder: {
    backgroundColor: AuroraColors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
