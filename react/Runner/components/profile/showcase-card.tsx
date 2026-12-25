import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import Svg, { Polygon } from 'react-native-svg';

import { BadgeIcon, tierForRunnerRank } from '@/components/badge-icon';
import { HeroSprite } from '@/components/hero-sprite';
import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { getAchievementIconName, IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import type { ShowcaseItem } from '@/services/profileCardService';
import { MAX_SHOWCASE_ITEMS } from '@/services/profileLookService';
import { formatKm } from '@/services/runProgress';

const THING_SIZE = 56;
const BADGE_SIZE = 48;
const RANK_CATEGORY = 'Runner Rank';

/** A hexagon with a flat top, like the map's, that fills a 100 by 100 box from side to side. */
const HEX_POINTS = '98,50 74,91.6 26,91.6 2,50 26,8.4 74,8.4';

export function showcaseItemName(item: ShowcaseItem): string {
  if (item.kind === 'badge') return `${item.title} badge`;
  if (item.kind === 'hero') return `${item.name} hero`;
  return `${formatKm(item.km)} km run`;
}

/** A number in a hexagon, the size of the other things in a showcase. */
export function RunHex({ value, unit }: { value: string; unit: string }) {
  return (
    <View style={styles.thing}>
      <Svg width={THING_SIZE} height={THING_SIZE} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <Polygon
          points={HEX_POINTS}
          fill={AuroraColors.surfaceStrong}
          stroke={AuroraColors.border}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      </Svg>
      <ThemedText
        type="bodySmall"
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.15}
        style={styles.runValue}>
        {value}
      </ThemedText>
      <ThemedText type="caption" variant="secondary" maxFontSizeMultiplier={1.15} style={styles.runUnit}>
        {unit}
      </ThemedText>
    </View>
  );
}

/** One badge, hero or run as a picture. Silent for screen readers: whatever holds it says its name. */
export function ShowcaseThing({ item }: { item: ShowcaseItem }) {
  if (item.kind === 'run') return <RunHex value={formatKm(item.km)} unit="km" />;
  return (
    <View style={styles.thing}>
      {item.kind === 'badge' ? (
        <BadgeIcon
          icon={getAchievementIconName(item.icon)}
          tier={item.category === RANK_CATEGORY ? tierForRunnerRank(item.requirement_value) : 'default'}
          size={BADGE_SIZE}
        />
      ) : (
        <HeroSprite slug={item.slug} tier={item.tier} size={THING_SIZE} />
      )}
    </View>
  );
}

interface EditButtonProps {
  label: string;
  icon: 'plus' | 'pencil';
  onPress: () => void;
}

function EditButton({ label, icon, onPress }: EditButtonProps) {
  const [pressed, setPressed] = useState(false);
  const isEmptyPlace = icon === 'plus';
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      hitSlop={isEmptyPlace ? 4 : 6}
      accessibilityRole="button"
      accessibilityLabel={label}>
      <Animated.View
        style={[
          isEmptyPlace ? styles.emptyPlace : styles.pencil,
          {
            transform: [{ scale: pressed ? 0.96 : 1 }],
            transitionProperty: 'transform',
            transitionDuration: '120ms',
            transitionTimingFunction: 'ease-out',
          },
        ]}>
        <IconSymbol name={icon} size={14} color={isEmptyPlace ? AuroraColors.textMuted : AuroraColors.text} />
      </Animated.View>
    </Pressable>
  );
}

interface ShowcaseCardProps {
  items: ShowcaseItem[];
  /** Only on the runner's own profile. Also shows the empty places. */
  onEdit?: () => void;
}

/** The few things a runner is proud of, on their profile. */
export function ShowcaseCard({ items, onEdit }: ShowcaseCardProps) {
  const shown = items.slice(0, MAX_SHOWCASE_ITEMS);
  if (shown.length === 0 && !onEdit) return null;
  const emptyPlaces = onEdit ? MAX_SHOWCASE_ITEMS - shown.length : 0;

  return (
    <GlassCard>
      <View style={styles.header}>
        <ThemedText type="bodyBold" accessibilityRole="header" style={styles.title}>Showcase</ThemedText>
        {onEdit && <EditButton label="Edit showcase" icon="pencil" onPress={onEdit} />}
      </View>
      <View style={styles.row}>
        {shown.map((item) => (
          <View
            key={`${item.kind}-${item.id}`}
            style={styles.column}
            accessible
            accessibilityRole="image"
            accessibilityLabel={showcaseItemName(item)}>
            <ShowcaseThing item={item} />
          </View>
        ))}
        {onEdit &&
          Array.from({ length: emptyPlaces }, (_, i) => (
            <View key={`empty-${i}`} style={styles.column}>
              <EditButton label="Add to showcase" icon="plus" onPress={onEdit} />
            </View>
          ))}
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginBottom: Spacing.sm },
  title: { flex: 1 },
  row: { flexDirection: 'row' },
  column: { flex: 1, minHeight: THING_SIZE, alignItems: 'center', justifyContent: 'center' },
  thing: { width: THING_SIZE, height: THING_SIZE, alignItems: 'center', justifyContent: 'center' },
  runValue: { maxWidth: THING_SIZE - Spacing.sm, fontWeight: '600', lineHeight: 18, fontVariant: ['tabular-nums'] },
  runUnit: { lineHeight: 14 },
  pencil: {
    width: 32,
    height: 32,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.surfaceStrong,
  },
  emptyPlace: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: AuroraColors.textFaint,
  },
});
