import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { AuroraColors } from '@/constants/theme';

/** Anything above this is shown as "99+" rather than a count wide enough to break the pill. */
const BADGE_MAX = 99;

export function formatBadgeCount(count: number | string): string {
  if (typeof count === 'string') return count;
  return count > BADGE_MAX ? `${BADGE_MAX}+` : String(count);
}

/**
 * The app's one unread-count pill — tab bar, header icon buttons and
 * conversation rows all render this so a count reads the same everywhere
 * (and caps the same way). Callers position it; `style` is merged last.
 */
export function NotificationBadge({
  count,
  style,
}: {
  count: number | string;
  style?: StyleProp<ViewStyle>;
}) {
  if (!count) return null;

  return (
    <View style={[styles.badge, style]}>
      <ThemedText
        style={styles.label}
        lightColor={AuroraColors.onPrimary}
        darkColor={AuroraColors.onPrimary}>
        {formatBadgeCount(count)}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: AuroraColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  label: {
    fontSize: 10,
    lineHeight: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
