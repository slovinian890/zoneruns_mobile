import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';

interface BuyTileProps {
  title: string;
  subtitle: string;
  caption?: string;
  badge?: string;
  icon?: IconSymbolName;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}

/** A single buyable tile (plan, coin pack, …) — used on the Store screen and the Premium paywall. */
export function BuyTile({ title, subtitle, caption, badge, icon, busy, disabled, onPress }: BuyTileProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${caption ?? title}, ${subtitle}`}
      style={({ pressed }) => [styles.tile, disabled && !busy && styles.disabled, pressed && styles.pressed]}>
      {badge && (
        <View style={styles.badge}>
          <ThemedText type="caption" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary}>
            {badge}
          </ThemedText>
        </View>
      )}
      {icon && <IconSymbol name={icon} size={22} color={AuroraColors.accentAmber} />}
      <ThemedText type="h3">{title}</ThemedText>
      {caption && <ThemedText type="caption" variant="muted">{caption}</ThemedText>}
      <View style={styles.tilePrice}>
        {busy ? (
          <ActivityIndicator size="small" color={AuroraColors.onPrimary} />
        ) : (
          <ThemedText type="bodySmall" lightColor={AuroraColors.onPrimary} darkColor={AuroraColors.onPrimary}>
            {subtitle}
          </ThemedText>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
    paddingHorizontal: 6,
    borderRadius: BorderRadius.large,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.surfaceSolid,
  },
  tilePrice: {
    marginTop: 6,
    minHeight: 30,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.primary,
  },
  badge: {
    position: 'absolute',
    top: -9,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.accentAmber,
  },
  disabled: { opacity: 0.45 },
  pressed: { transform: [{ scale: 0.97 }] },
});
