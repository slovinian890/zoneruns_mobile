import { StyleSheet } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius } from '@/constants/theme';

/** The runner's coins, in the corner of a screen where they can be spent. */
export function CoinPill({ coins, onPress }: { coins: number; onPress: () => void }) {
  return (
    <Pressable
      style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
      hitSlop={8}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${coins} coins. Get more`}>
      <IconSymbol name="coins.fill" size={14} color={AuroraColors.accentAmber} />
      <ThemedText type="bodyBold" style={styles.text} maxFontSizeMultiplier={1.4}>{coins.toLocaleString('en-US')}</ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.surface,
  },
  pressed: { backgroundColor: AuroraColors.surfaceStrong },
  text: { fontVariant: ['tabular-nums'] },
});
