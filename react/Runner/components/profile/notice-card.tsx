import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { AuroraColors, Spacing } from '@/constants/theme';

interface NoticeCardProps {
  icon: IconSymbolName;
  title: string;
  text: string;
  onPress: () => void;
}

/** Something on Profile that waits for the runner, such as a new title or watch runs to review. */
export function NoticeCard({ icon, title, text, onPress }: NoticeCardProps) {
  return (
    <GlassCard onPress={onPress}>
      <View style={styles.row}>
        <IconSymbol name={icon} size={20} color={AuroraColors.accentAmber} />
        <View style={styles.text}>
          <ThemedText type="bodyBold">{title}</ThemedText>
          <ThemedText type="bodySmall" variant="secondary">{text}</ThemedText>
        </View>
        <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 4,
  },
  text: {
    flex: 1,
    gap: 2,
  },
});
