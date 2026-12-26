/** The dark buttons that float over a map. */
import type { ReactNode, Ref } from 'react';
import { StyleSheet, type View, type StyleProp, type ViewStyle } from 'react-native';

import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Shadows, Spacing } from '@/constants/theme';

const SIZE = 44;

interface RoundButtonProps {
  icon: IconSymbolName;
  label: string;
  onPress: () => void;
  /** Lit up while what it opens or switches is on. */
  active?: boolean;
  ref?: Ref<View>;
}

export function RoundButton({ icon, label, onPress, active = false, ref }: RoundButtonProps) {
  return (
    <Pressable
      ref={ref}
      onPress={onPress}
      style={({ pressed }) => [
        styles.floating,
        styles.round,
        active && styles.active,
        pressed && styles.pressed,
      ]}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}>
      <IconSymbol name={icon} size={18} color={active ? AuroraColors.onPrimary : AuroraColors.text} />
    </Pressable>
  );
}

interface PillProps {
  children: ReactNode;
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  /** For a pill that is a switch. */
  checked?: boolean;
  ref?: Ref<View>;
}

export function MapPill({ children, label, onPress, style, checked, ref }: PillProps) {
  return (
    <Pressable
      ref={ref}
      onPress={onPress}
      style={({ pressed }) => [styles.floating, styles.pill, style, pressed && styles.pressed]}
      hitSlop={4}
      accessibilityRole={checked === undefined ? 'button' : 'switch'}
      accessibilityLabel={label}
      accessibilityState={checked === undefined ? undefined : { checked }}>
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  floating: {
    ...Shadows.card,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.chrome,
  },
  round: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  active: { backgroundColor: AuroraColors.primary },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minHeight: 38,
    paddingHorizontal: Spacing.sm + 3,
    borderRadius: BorderRadius.full,
  },
  pressed: { opacity: 0.7 },
});
