import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { AuroraColors, BorderRadius } from '@/constants/theme';
import type { SpotifyTrack } from '@/services/spotifyService';

/** Beside the name of someone who's on a run right now. It stands still on purpose: a list can show many of them. */
export function RunningBadge() {
  return (
    <View style={styles.badge} accessible accessibilityLabel="Running now">
      <IconSymbol name="figure.run" size={11} color={AuroraColors.onPrimary} />
      <ThemedText style={styles.text} maxFontSizeMultiplier={1.3}>
        Running
      </ThemedText>
    </View>
  );
}

/** What a runner is listening to on Spotify during their run. */
export function NowPlaying({ track }: { track: SpotifyTrack }) {
  return (
    <View style={styles.trackRow}>
      <IconSymbol name="music.note" size={10} color={AuroraColors.textMuted} />
      <ThemedText type="caption" variant="muted" numberOfLines={1} style={styles.trackText}>
        {track.name} — {track.artist}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingVertical: 1,
    paddingHorizontal: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.primary,
  },
  text: {
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '700',
    color: AuroraColors.onPrimary,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  trackText: {
    flexShrink: 1,
  },
});
