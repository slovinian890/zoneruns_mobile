import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import type { MyGroups } from '@/hooks/use-my-group';
import { formatPlace } from '@/services/leaderboardService';
import { formatTiles } from '@/services/tiles';

interface MyGroupCardProps {
  groups: MyGroups;
  onOpenGroup: (groupId: string) => void;
  onOpenChat: (groupId: string) => void;
  onOpenGroups: () => void;
}

/** The runner's group on top of Social: how it's doing and what was said in it. Or the way into one. */
export function MyGroupCard({ groups: { group, count }, onOpenGroup, onOpenChat, onOpenGroups }: MyGroupCardProps) {
  const color = group?.color ?? AuroraColors.chromeRaised;
  const facts = group
    ? [formatTiles(group.tiles), group.weekPlace && `${formatPlace(group.weekPlace)} this week`].filter(Boolean).join(', ')
    : 'Take tiles together with your friends';

  return (
    <View style={styles.block}>
      <GlassCard
        padding={0}
        onPress={() => (group ? onOpenGroup(group.id) : onOpenGroups())}
        style={group && { borderRadius: BorderRadius.large + 4, borderWidth: 1, borderColor: color }}>
        <View style={styles.row}>
          <View style={[styles.mark, { backgroundColor: color }]}>
            <IconSymbol name="person.2.fill" size={20} color={group ? AuroraColors.onPrimary : AuroraColors.text} />
          </View>
          <View style={styles.texts}>
            <ThemedText type="bodyBold" numberOfLines={1}>{group?.name ?? 'Find a group'}</ThemedText>
            <ThemedText type="bodySmall" variant="secondary" numberOfLines={1}>{facts}</ThemedText>
          </View>
          {group && group.newMessages > 0 && (
            <Pressable
              onPress={() => onOpenChat(group.id)}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={`${group.newMessages} new messages. Open the chat`}>
              <ThemedText type="bodySmall" style={[styles.new, { color }]}>{group.newMessages} new</ThemedText>
            </Pressable>
          )}
          <IconSymbol name="chevron.right" size={14} color={AuroraColors.textMuted} />
        </View>
      </GlassCard>
      {count > 1 && (
        <Pressable onPress={onOpenGroups} hitSlop={8} accessibilityRole="button" style={styles.more}>
          <ThemedText type="bodySmall" variant="secondary">
            {count === 2 ? 'Your other group' : `Your ${count - 1} other groups`}
          </ThemedText>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: Spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 2, padding: Spacing.sm + 4 },
  mark: { width: 42, height: 42, borderRadius: BorderRadius.card, alignItems: 'center', justifyContent: 'center' },
  texts: { flex: 1 },
  new: { fontWeight: '700' },
  more: { alignSelf: 'flex-end', paddingHorizontal: Spacing.xs },
});
