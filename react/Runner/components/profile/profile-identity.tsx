import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { AuroraColors, Spacing } from '@/constants/theme';
import type { ProfileCard } from '@/services/profileCardService';

/** The photo next to the name, on every profile. */
export const PROFILE_AVATAR_SIZE = 54;

interface ProfileIdentityProps {
  card: Pick<ProfileCard, 'username' | 'display_name' | 'bio' | 'location' | 'title' | 'followers' | 'following' | 'tiles'>;
  /** PROFILE_AVATAR_SIZE wide. The own profile leaves an empty box here, because its photo melts away on scroll. */
  avatar: ReactNode;
  /** The pill on the right: Edit or Follow. */
  action: ReactNode;
  /** Shown while there is no bio, for the runner's own profile. */
  bioHint?: string;
  /** Shown while no title is worn, for the runner's own profile. */
  titleHint?: string;
  onPressBio?: () => void;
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
      <ThemedText style={styles.countValue} numberOfLines={1} adjustsFontSizeToFit>
        {value.toLocaleString('en-US')}
      </ThemedText>
      <ThemedText type="caption" variant="secondary" numberOfLines={1}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

/** Photo, name, bio with the title, and the three counts: the block under the banner of every profile. */
export function ProfileIdentity({
  card,
  avatar,
  action,
  bioHint,
  titleHint,
  onPressBio,
  onPressTitle,
  onPressFollowers,
  onPressFollowing,
  onPressTiles,
}: ProfileIdentityProps) {
  const handle = [`@${card.username}`, card.location].filter(Boolean).join(' · ');
  const bio = card.bio || bioHint;
  const title = card.title?.name ?? titleHint;

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        {avatar}
        <View style={styles.names}>
          <ThemedText style={styles.name} numberOfLines={1} accessibilityRole="header">
            {card.display_name || card.username}
          </ThemedText>
          <ThemedText type="caption" variant="secondary" numberOfLines={1}>
            {handle}
          </ThemedText>
        </View>
        <View style={styles.action}>{action}</View>
      </View>

      {(bio || title) && (
        <ThemedText type="bodySmall" variant="secondary" style={styles.bio}>
          {bio && (
            <ThemedText
              type="bodySmall"
              variant="secondary"
              onPress={onPressBio}
              accessibilityRole={onPressBio ? 'button' : undefined}>
              {bio}
            </ThemedText>
          )}
          {bio && title && '  '}
          {title && (
            <ThemedText
              type="bodySmall"
              onPress={onPressTitle}
              accessibilityRole={onPressTitle ? 'button' : undefined}
              accessibilityLabel={card.title ? `Title: ${title}` : title}
              style={[styles.title, { color: card.title?.color ?? AuroraColors.textMuted }]}>
              {title}
            </ThemedText>
          )}
        </ThemedText>
      )}

      <View style={styles.counts}>
        <Count value={card.followers} label={card.followers === 1 ? 'follower' : 'followers'} onPress={onPressFollowers} />
        <Count value={card.following} label="following" onPress={onPressFollowing} />
        <Count value={card.tiles} label={card.tiles === 1 ? 'tile' : 'tiles'} onPress={onPressTiles} />
      </View>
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
  names: {
    flex: 1,
    minHeight: PROFILE_AVATAR_SIZE,
    justifyContent: 'center',
  },
  name: {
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
  },
  count: {
    flex: 1,
    paddingVertical: 2,
  },
  countValue: {
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  pressed: {
    opacity: 0.6,
  },
});
