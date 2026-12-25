import { Children, Fragment, useState, type PropsWithChildren, type ReactNode } from 'react';
import { StyleSheet, Switch, View, type AccessibilityProps } from 'react-native';
import Animated from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { listRowDividerStyle } from '@/components/ui/list-row';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, Spacing } from '@/constants/theme';

const ICON_SIZE = 34;

/** A titled glass card of settings rows, with a hairline between each. */
export function SettingsSection({ title, children }: PropsWithChildren<{ title: string }>) {
  // toArray drops the `false` left by conditional rows, so no stray dividers.
  const rows = Children.toArray(children);
  return (
    <View style={styles.section}>
      <ThemedText type="bodySmall" variant="secondary" style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </ThemedText>
      <GlassCard padding={0}>
        {rows.map((row, i) => (
          <Fragment key={i}>
            {i > 0 && <View style={[listRowDividerStyle, styles.divider]} />}
            {row}
          </Fragment>
        ))}
      </GlassCard>
    </View>
  );
}

interface SettingsRowProps {
  icon: IconSymbolName;
  title: string;
  subtitle?: string;
  /** Red text and icon, for actions that can't be undone. */
  danger?: boolean;
  /** Replaces the chevron shown on tappable rows. */
  trailing?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  accessibility?: AccessibilityProps;
  /** Rendered under the text, e.g. a SegmentedControl. */
  children?: ReactNode;
}

export function SettingsRow({
  icon,
  title,
  subtitle,
  danger,
  trailing,
  onPress,
  disabled,
  accessibility,
  children,
}: SettingsRowProps) {
  const [pressed, setPressed] = useState(false);
  const tint = danger ? AuroraColors.danger : AuroraColors.text;

  const row = (
    <Animated.View
      style={[
        styles.row,
        {
          opacity: disabled ? 0.5 : pressed ? 0.6 : 1,
          transitionProperty: 'opacity',
          transitionDuration: '100ms',
          transitionTimingFunction: 'ease-out',
        },
      ]}>
      <View style={styles.rowMain}>
        <View style={styles.icon}>
          <IconSymbol name={icon} size={16} color={tint} />
        </View>
        <View style={styles.text}>
          <ThemedText type="body" lightColor={tint} darkColor={tint}>{title}</ThemedText>
          {subtitle && <ThemedText type="bodySmall" variant="secondary">{subtitle}</ThemedText>}
        </View>
        {trailing ?? (onPress && <IconSymbol name="chevron.right" size={14} color={AuroraColors.textFaint} />)}
      </View>
      {children}
    </Animated.View>
  );

  if (!onPress) return row;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      {...accessibility}>
      {row}
    </Pressable>
  );
}

interface SettingsSwitchRowProps {
  icon: IconSymbolName;
  title: string;
  subtitle?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}

/** The whole row toggles, not just the small switch at its end. */
export function SettingsSwitchRow({ icon, title, subtitle, value, onChange }: SettingsSwitchRowProps) {
  return (
    <SettingsRow
      icon={icon}
      title={title}
      subtitle={subtitle}
      onPress={() => onChange(!value)}
      accessibility={{ accessibilityRole: 'switch', accessibilityState: { checked: value } }}
      trailing={
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Switch
            value={value}
            trackColor={{ false: AuroraColors.surfaceStrong, true: AuroraColors.primary }}
            thumbColor={value ? AuroraColors.onPrimary : AuroraColors.textMuted}
            ios_backgroundColor={AuroraColors.surfaceStrong}
          />
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: Spacing.lg,
  },
  sectionTitle: {
    marginBottom: Spacing.sm,
    marginLeft: Spacing.md,
  },
  divider: {
    marginLeft: Spacing.md + ICON_SIZE + Spacing.sm,
  },
  row: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 4,
    gap: Spacing.sm + 4,
  },
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  icon: {
    width: ICON_SIZE,
    height: ICON_SIZE,
    borderRadius: ICON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.primarySoft,
  },
  text: {
    flex: 1,
    gap: 2,
  },
});
