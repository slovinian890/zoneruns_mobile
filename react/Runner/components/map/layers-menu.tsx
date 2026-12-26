import { StyleSheet, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp, ReduceMotion } from 'react-native-reanimated';

import { ThemedText } from '@/components/themed-text';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Shadows, Spacing } from '@/constants/theme';

interface RowProps {
  icon: IconSymbolName;
  title: string;
  text: string;
  isOn?: boolean;
  isLocked?: boolean;
  onPress: () => void;
}

function Row({ icon, title, text, isOn, isLocked, onPress }: RowProps) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityState={{ selected: !!isOn }}
      accessibilityLabel={`${title}. ${text}`}>
      <IconSymbol name={icon} size={18} color={AuroraColors.text} style={styles.icon} />
      <View style={styles.texts}>
        <ThemedText type="bodyBold">{title}</ThemedText>
        <ThemedText type="caption" variant="secondary">{text}</ThemedText>
      </View>
      {isLocked && <IconSymbol name="lock.fill" size={16} color={AuroraColors.textMuted} />}
      {isOn && <IconSymbol name="checkmark" size={16} color={AuroraColors.text} />}
    </Pressable>
  );
}

interface LayersMenuProps {
  isLiveOn: boolean;
  isHeatOn: boolean;
  /** Live runs and hot zones come with Premium. */
  isPremium: boolean;
  onLive: () => void;
  onHeat: () => void;
  onPickTiles: () => void;
}

/** What else the map can do, behind one button. */
export function LayersMenu({ isLiveOn, isHeatOn, isPremium, onLive, onHeat, onPickTiles }: LayersMenuProps) {
  return (
    <Animated.View
      style={styles.menu}
      entering={FadeInUp.duration(160).reduceMotion(ReduceMotion.System)}
      exiting={FadeOutUp.duration(120).reduceMotion(ReduceMotion.System)}>
      <Row
        icon="figure.run"
        title="Running now"
        text="Watch runners take tiles live"
        isOn={isLiveOn}
        isLocked={!isPremium}
        onPress={onLive}
      />
      <View style={styles.line} />
      <Row
        icon="flame.fill"
        title="Hot zones"
        text="Where tiles changed hands today"
        isOn={isHeatOn}
        isLocked={!isPremium}
        onPress={onHeat}
      />
      <View style={styles.line} />
      <Row icon="bounty.fill" title="Select tiles" text="Put a bounty on several at once" onPress={onPickTiles} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  menu: {
    ...Shadows.floating,
    alignSelf: 'flex-end',
    width: 280,
    borderRadius: BorderRadius.large,
    borderWidth: 1,
    borderColor: AuroraColors.border,
    backgroundColor: AuroraColors.chrome,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 2,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.md - 4,
  },
  pressed: { opacity: 0.6 },
  icon: { width: 22, textAlign: 'center' },
  texts: { flex: 1 },
  line: { height: StyleSheet.hairlineWidth, backgroundColor: AuroraColors.border },
});
