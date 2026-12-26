import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { CertifiedBadge } from '@/components/ui/certified-badge';
import { Pressable } from '@/components/ui/pressable';
import { RunningBadge } from '@/components/ui/running-badge';
import { AuroraColors, Spacing } from '@/constants/theme';
import { useIsRunning } from '@/hooks/use-running-now';
import type { ProfileCard } from '@/services/profileCardService';

/** The photo next to the name, on every profile. */
export const PROFILE_AVATAR_SIZE = 54;

interface ProfileIdentityProps {
  card: Pick<ProfileCard, 'id' | 'username' | 'display_name' | 'bio' | 'location' | 'title' | 'followers' | 'following' | 'tiles' | 'is_premium' | 'frame'>;
  /** PROFILE_AVATAR_SIZE wide. The own profile leaves an empty box here, because its photo melts away on scroll. */
  avatar: ReactNode;
  /** The pill on the right: Edit or Follow. */
  action: ReactNode;
  onPressTitle?: () => void;
  onPressFollowers?: () => void;
  onPressFollowing?: () => void;
  onPressTiles?: () => void;
}

interface CountProps {
  value: number;
  label: string;
  onPress?: () => void;
}

function Count({ value, label, onPress }: CountProps) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessible
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`${value} ${label}`}
      style={({ pressed }) => [styles.count, pressed && styles.pressed]}>
      <ThemedText type="bodySmall" variant="secondary" numberOfLines={1}>
        <ThemedText style={styles.countValue}>{value.toLocaleString('en-US')}</ThemedText> {label}
      </ThemedText>
    </Pressable>
  );
}

/** Photo, name, title and city, the three counts and the bio: the block under the banner of every profile. */
export function ProfileIdentity({
  card,
  avatar,
  action,
  onPressTitle,
  onPressFollowers,
  onPressFollowing,
  onPressTiles,
}: ProfileIdentityProps) {
  const isRunning = useIsRunning(card.id);

  // The @name only stands there when there's no title to say.
  const facts = card.title ? card.location && ` · ${card.location}` : [`@${card.username}`, card.location].filter(Boolean).join(' · ');

  return (
    <View style={styles.container}>
      <View style={[styles.row, card.frame && styles.framedRow]}>
        {avatar}
        <View style={styles.names}>
          <View style={styles.nameRow}>
            <ThemedText style={styles.name} numberOfLines={1} accessibilityRole="header">
              {card.display_name || card.username}
            </ThemedText>
            {card.is_premium && <CertifiedBadge size={18} />}
            {isRunning && <RunningBadge />}
          </View>
          <ThemedText type="caption" variant="secondary" numberOfLines={1}>
            {card.title && (
              <ThemedText
                type="caption"
                onPress={onPressTitle}
                accessibilityRole={onPressTitle ? 'button' : undefined}
                accessibilityLabel={`Title: ${card.title.name}`}
                style={[styles.title, { color: card.title.color }]}>
                {card.title.name}
              </ThemedText>
            )}
            {facts}
          </ThemedText>
        </View>
        <View style={styles.action}>{action}</View>
      </View>

      <View style={styles.counts}>
        <Count value={card.tiles} label={card.tiles === 1 ? 'tile' : 'tiles'} onPress={onPressTiles} />
        <Count value={card.followers} label={card.followers === 1 ? 'follower' : 'followers'} onPress={onPressFollowers} />
        <Count value={card.following} label="following" onPress={onPressFollowing} />
      </View>
      {card.bio && (
        <ThemedText type="bodySmall" variant="secondary" style={styles.bio}>
          {card.bio}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: Spacing.sm,
  },
  // Aligned to the top: the photo has to stay where the own profile draws it, also when large text makes the names taller.
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  // The frame reaches past the photo, so everything else makes a little room.
  framedRow: {
    gap: Spacing.sm + 6,
    marginBottom: Spacing.xs,
  },
  names: {
    flex: 1,
    minHeight: PROFILE_AVATAR_SIZE,
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    flexShrink: 1,
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  action: {
    minHeight: PROFILE_AVATAR_SIZE,
    justifyContent: 'center',
  },
  bio: {
    lineHeight: 20,
  },
  title: {
    fontWeight: '600',
  },
  counts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: Spacing.md,
  },
  count: {
    minHeight: 32,
    justifyContent: 'center',
  },
  countValue: {
    fontSize: 17,
    lineHeight: 22,
    color: AuroraColors.text,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: 0.6,
  },
});
