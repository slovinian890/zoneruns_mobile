import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';

import { RunPicture } from '@/components/feed/run-picture';
import { RunnerName } from '@/components/runner-look';
import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui/avatar';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import { useRunnerLook } from '@/hooks/use-runner-look';
import type { PostWithAuthor, ReactionKind } from '@/services/supabase';
import { formatTileChange } from '@/services/tiles';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

const MAP_HEIGHT = 300;
const HEADER_COVER = 56;
const STATS_COVER = 84;

const REACTIONS: { kind: ReactionKind; emoji: string; label: string }[] = [
  { kind: 'fire', emoji: '🔥', label: 'Fire' },
  { kind: 'crown', emoji: '👑', label: 'Crown' },
  { kind: 'swords', emoji: '⚔️', label: 'Swords' },
  { kind: 'skull', emoji: '💀', label: 'Skull' },
];

interface RunPostCardProps {
  post: PostWithAuthor;
  /** "6h ago" */
  postedAgo: string;
  /** Empty when it wasn't recorded. */
  duration: string;
  /** Your own posts show the uncut route, which nobody else gets. */
  isOwn: boolean;
  commentsOpen: boolean;
  onOpenRun: () => void;
  onOpenAuthor: () => void;
  onReact: (kind: ReactionKind) => void;
  onToggleComments: () => void;
  /** Report/block menu. Left out on your own posts. */
  onOpenMenu?: () => void;
  /** The open comment thread. */
  children?: ReactNode;
}

export function RunPostCard({
  post,
  postedAgo,
  duration,
  isOwn,
  commentsOpen,
  onOpenRun,
  onOpenAuthor,
  onReact,
  onToggleComments,
  onOpenMenu,
  children,
}: RunPostCardProps) {
  const frame = useRunnerLook(post.user_id)?.frame;
  const { runs: run, run_card: card, profiles: author, latest_comment: comment } = post;
  if (!run) return null;

  const trailColor = run.trail_color || DEFAULT_TRAIL_COLOR;
  const km = Number(run.distance_km || 0);
  const hasMap = !!(card?.route || card?.center);
  const commentCount = post.comments_count ?? 0;
  const chips = [
    card?.weakened ? `${card.weakened} weakened` : null,
    card?.cleared ? `${card.cleared} cleared` : null,
  ].filter((label) => label !== null);
  const mapNote =
    km === 0
      ? 'No distance recorded'
      : !card?.route
        ? 'Short run, trail hidden'
        : isOwn
          ? 'Only you see the full route'
          : '';
  // Until the server knows reactions there's only one kind of like to give.
  const reactions = post.reactions ? REACTIONS : REACTIONS.slice(0, 1);

  return (
    <View style={styles.card}>
      <View style={hasMap ? styles.hero : styles.heroWithoutMap}>
        {hasMap && card && (
          <View style={StyleSheet.absoluteFill}>
            <RunPicture card={card} trailColor={trailColor} height={MAP_HEIGHT} coveredTop={HEADER_COVER} coveredBottom={STATS_COVER} />
          </View>
        )}
        <LinearGradient colors={['rgba(12,12,14,0.85)', 'rgba(12,12,14,0)']} style={styles.topFade} pointerEvents="none" />
        <LinearGradient
          colors={['rgba(26,26,29,0)', 'rgba(26,26,29,0.85)', AuroraColors.bgElevated]}
          locations={[0, 0.6, 1]}
          style={styles.bottomFade}
          pointerEvents="none"
        />

        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onOpenRun}
          accessibilityRole="button"
          accessibilityLabel="Open run details"
        />

        <View style={styles.header} pointerEvents="box-none">
          <Pressable style={styles.author} onPress={onOpenAuthor} accessibilityRole="button">
            {/* A photo frame takes the place of the ring. */}
            <View style={[styles.avatarRing, { borderColor: frame ? 'transparent' : trailColor }]}>
              <Avatar uri={author?.avatar_url} size={36} frame={frame} />
            </View>
            <View style={styles.authorText}>
              <View style={styles.nameRow}>
                <RunnerName userId={post.user_id} type="bodyBold" containerStyle={styles.name}>
                  {author?.display_name || author?.username || 'Unknown'}
                </RunnerName>
                {card?.groupName && (
                  <ThemedText type="bodySmall" variant="secondary" numberOfLines={1} style={styles.group}>
                    [{card.groupName}]
                  </ThemedText>
                )}
              </View>
              <ThemedText type="caption" variant="secondary">
                {card?.rankRuns ? `🏅 ${card.rankRuns} runs · ` : ''}
                {postedAgo}
              </ThemedText>
            </View>
          </Pressable>
          {onOpenMenu && (
            <Pressable
              onPress={onOpenMenu}
              hitSlop={10}
              style={styles.menu}
              accessibilityRole="button"
              accessibilityLabel="Report or block">
              <IconSymbol name="ellipsis" size={18} color={AuroraColors.text} />
            </Pressable>
          )}
        </View>

        <View style={styles.stats} pointerEvents="none">
          <View>
            {km > 0 && <ThemedText style={styles.distance}>{km.toFixed(2)} km</ThemedText>}
            <ThemedText type="bodySmall" variant="secondary" style={styles.tabular}>
              {[duration, km > 0 && run.pace && `${run.pace} /km`].filter(Boolean).join(' · ')}
            </ThemedText>
          </View>
          {hasMap && (
            <ThemedText style={styles.mapNote}>
              {mapNote && `${mapNote}\n`}© OpenFreeMap © OpenStreetMap
            </ThemedText>
          )}
        </View>
      </View>

      <View style={styles.body}>
        {(!!card?.captured || chips.length > 0) && (
          <View style={styles.chips}>
            {!!card?.captured && (
              <View style={[styles.chip, styles.capturedChip]}>
                <ThemedText type="bodySmall" style={styles.capturedText}>
                  {formatTileChange(card.captured)}
                </ThemedText>
              </View>
            )}
            {chips.map((label) => (
              <View key={label} style={styles.chip}>
                <ThemedText type="bodySmall" style={styles.chipText}>
                  {label}
                </ThemedText>
              </View>
            ))}
          </View>
        )}

        {!!post.content && <ThemedText type="body">{post.content}</ThemedText>}

        <View style={styles.reactions}>
          {reactions.map(({ kind, emoji, label }) => {
            const count = post.reactions ? (post.reactions[kind] ?? 0) : (post.likes_count ?? 0);
            const mine = post.my_reaction === kind;
            return (
              <Pressable
                key={kind}
                onPress={() => onReact(kind)}
                hitSlop={{ top: 6, bottom: 6 }}
                style={({ pressed }) => [styles.reaction, mine && styles.reactionMine, pressed && styles.reactionPressed]}
                accessibilityRole="button"
                accessibilityState={{ selected: mine }}
                accessibilityLabel={`${label}, ${count}`}>
                <ThemedText style={[styles.emoji, count === 0 && styles.emojiUnused]}>{emoji}</ThemedText>
                {count > 0 && (
                  <ThemedText type="bodySmall" style={styles.tabular}>
                    {count}
                  </ThemedText>
                )}
              </Pressable>
            );
          })}
        </View>

        <Pressable
          onPress={onToggleComments}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityState={{ expanded: commentsOpen }}>
          {comment && !commentsOpen && (
            <ThemedText type="bodySmall" variant="secondary" numberOfLines={2}>
              <ThemedText type="bodySmall" style={styles.commentAuthor}>
                {comment.author}
              </ThemedText>{' '}
              {comment.content}
            </ThemedText>
          )}
          {(commentsOpen || commentCount !== 1) && (
            <ThemedText type="caption" variant="secondary">
              {commentsOpen ? 'Hide comments' : commentCount === 0 ? 'Add a comment' : `View all ${commentCount} comments`}
            </ThemedText>
          )}
        </Pressable>

        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: Spacing.md,
    borderRadius: BorderRadius.large + 4,
    overflow: 'hidden',
    backgroundColor: AuroraColors.bgElevated,
  },
  hero: { height: MAP_HEIGHT, justifyContent: 'space-between' },
  heroWithoutMap: { gap: Spacing.md },
  topFade: { position: 'absolute', top: 0, left: 0, right: 0, height: 90 },
  bottomFade: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 150 },
  header: { flexDirection: 'row', alignItems: 'center', padding: 14, gap: Spacing.sm },
  author: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  avatarRing: { borderWidth: 2, borderRadius: BorderRadius.full, padding: 1 },
  authorText: { flex: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1 },
  group: { flexShrink: 2 },
  menu: { padding: Spacing.xs },
  stats: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingHorizontal: 18 },
  distance: {
    fontSize: 38,
    lineHeight: 44,
    fontWeight: '700',
    letterSpacing: -1,
    color: AuroraColors.text,
    fontVariant: ['tabular-nums'],
  },
  tabular: { fontVariant: ['tabular-nums'] },
  mapNote: { fontSize: 10, lineHeight: 14, textAlign: 'right', color: AuroraColors.textMuted },
  body: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 18, gap: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.primarySoft,
  },
  capturedChip: { backgroundColor: AuroraColors.accentAmber },
  chipText: { fontWeight: '600' },
  capturedText: { fontWeight: '700', color: AuroraColors.onPrimary },
  reactions: {
    flexDirection: 'row',
    gap: 6,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AuroraColors.border,
  },
  reaction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: BorderRadius.full,
  },
  reactionMine: { backgroundColor: AuroraColors.primarySoft },
  reactionPressed: { transform: [{ scale: 0.94 }] },
  emoji: { fontSize: 18, lineHeight: 24 },
  emojiUnused: { opacity: 0.5 },
  commentAuthor: { fontWeight: '700' },
});
