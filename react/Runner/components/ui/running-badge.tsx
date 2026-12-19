import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { SpotifyTrack } from '@/services/spotifyService';

interface RunningBadgeProps {
  /** What they're currently listening to on Spotify, if connected and playing. */
  track?: SpotifyTrack | null;
}

/**
 * Small pulsing "Running now" chip — pairs with Avatar's `active` ring so a
 * friend who's out on a run is unmistakable the instant the list renders,
 * not just on a second glance. Shows their now-playing track underneath
 * when they've connected Spotify.
 */
export function RunningBadge({ track }: RunningBadgeProps) {
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, [pulse]);

  const pulseStyle = useAnimatedStyle(() => ({
    opacity: 0.7 + pulse.value * 0.3,
  }));

  return (
    <View style={styles.wrap}>
      <Animated.View style={[styles.badge, pulseStyle]}>
        <IconSymbol name="figure.run" size={11} color={AuroraColors.onPrimary} />
        <ThemedText type="caption" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary} style={styles.text}>
          Running now
        </ThemedText>
      </Animated.View>
      {track && (
        <View style={styles.trackRow}>
          <IconSymbol name="music.note" size={10} color={AuroraColors.textMuted} />
          <ThemedText type="caption" variant="muted" numberOfLines={1} style={styles.trackText}>
            {track.name} — {track.artist}
          </ThemedText>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'flex-start',
    gap: 2,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    marginTop: 2,
    paddingVertical: 2,
    paddingHorizontal: Spacing.xs + 2,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.primary,
  },
  text: {
    fontWeight: '700',
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: 200,
  },
  trackText: {
    flexShrink: 1,
  },
});
