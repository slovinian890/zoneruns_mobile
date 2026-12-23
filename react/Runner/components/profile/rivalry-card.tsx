import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { GlassCard } from '@/components/ui/glass-card';
import { AuroraColors, Spacing } from '@/constants/theme';
import type { Rivalry } from '@/services/profileCardService';

interface RivalryCardProps {
  /** The other runner. */
  name: string;
  rivalry: Rivalry;
}

interface CompareRowProps {
  label: string;
  name: string;
  mine: number;
  theirs: number;
}

/** Wide enough for "1,234". Grows with the phone's text size, and is the same in every row so the bars line up. */
const NUMBER_WIDTH = 52;
/** A share this small still shows as a dot. */
const MIN_BAR_WIDTH = 6;

const tiles = (count: number) => `${count.toLocaleString('en-US')} ${count === 1 ? 'tile' : 'tiles'}`;

/** What the two runners took from each other, in one or two sentences. */
export function describeHistory(name: string, iTook: number, theyTook: number): string {
  if (iTook === 0 && theyTook === 0) return "You haven't taken any tiles from each other yet.";
  // Whoever took more comes first, so "back" is never more than what was lost.
  if (iTook >= theyTook) {
    const reply = theyTook === 0 ? `${name} hasn't taken any back.` : `${name} took ${theyTook.toLocaleString('en-US')} back.`;
    return `You took ${tiles(iTook)} from ${name}. ${reply}`;
  }
  const reply = iTook === 0 ? "You haven't taken any back." : `You took ${iTook.toLocaleString('en-US')} back.`;
  return `${name} took ${tiles(theyTook)} from you. ${reply}`;
}

/** My part of the bar, 0 to 1. Null when neither has anything, which is an empty bar. */
export function myShare(mine: number, theirs: number): number | null {
  const total = mine + theirs;
  return total > 0 ? mine / total : null;
}

function SplitBar({ mine, theirs }: { mine: number; theirs: number }) {
  const share = myShare(mine, theirs);
  if (share === null) return <View style={[styles.bar, styles.emptyBar]} />;
  return (
    <View style={styles.bar}>
      {share > 0 && <View style={[styles.segment, styles.mySegment, { flex: share }]} />}
      {share < 1 && <View style={[styles.segment, styles.theirSegment, { flex: 1 - share }]} />}
    </View>
  );
}

function CompareRow({ label, name, mine, theirs }: CompareRowProps) {
  const { fontScale } = useWindowDimensions();
  const isEven = mine === theirs;
  const myColor = isEven ? AuroraColors.text : mine > theirs ? AuroraColors.zoneMine : AuroraColors.textMuted;
  const theirColor = isEven ? AuroraColors.text : theirs > mine ? AuroraColors.zoneRival : AuroraColors.textMuted;
  const width = NUMBER_WIDTH * fontScale;
  const [myText, theirText] = [mine, theirs].map((value) => value.toLocaleString('en-US'));

  return (
    <View style={styles.row} accessible accessibilityLabel={`${label}: you ${myText}, ${name} ${theirText}`}>
      <ThemedText type="bodyBold" numberOfLines={1} adjustsFontSizeToFit style={[styles.number, { width, color: myColor }]}>
        {myText}
      </ThemedText>
      <View style={styles.middle}>
        <ThemedText type="caption" variant="secondary" numberOfLines={1} style={styles.label}>
          {label}
        </ThemedText>
        <SplitBar mine={mine} theirs={theirs} />
      </View>
      <ThemedText
        type="bodyBold"
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[styles.number, styles.theirNumber, { width, color: theirColor }]}>
        {theirText}
      </ThemedText>
    </View>
  );
}

/** Rounded before comparing, so two numbers that look the same never have a leader. */
const roundKm = (km: number) => Math.round(km * 10) / 10;

/** The signed-in runner next to the one whose profile this is, and what they took from each other. */
export function RivalryCard({ name, rivalry }: RivalryCardProps) {
  const { me, them, i_took, they_took } = rivalry;
  return (
    <View style={styles.cards}>
      <GlassCard>
        <ThemedText type="bodyBold" accessibilityRole="header" numberOfLines={2} style={styles.title}>
          You and {name}
        </ThemedText>
        <View style={styles.rows}>
          <CompareRow label="Tiles" name={name} mine={me.tiles} theirs={them.tiles} />
          <CompareRow label="Km this month" name={name} mine={roundKm(me.month_km)} theirs={roundKm(them.month_km)} />
          <CompareRow label="Streak" name={name} mine={me.streak} theirs={them.streak} />
        </View>
      </GlassCard>
      <GlassCard>
        <ThemedText type="bodyBold" accessibilityRole="header" style={styles.title}>
          Between you
        </ThemedText>
        <ThemedText type="bodySmall" variant="secondary">
          {describeHistory(name, i_took, they_took)}
        </ThemedText>
      </GlassCard>
    </View>
  );
}

const styles = StyleSheet.create({
  cards: {
    gap: Spacing.sm,
  },
  title: {
    marginBottom: Spacing.sm,
  },
  rows: {
    gap: Spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  number: {
    fontVariant: ['tabular-nums'],
  },
  theirNumber: {
    textAlign: 'right',
  },
  middle: {
    flex: 1,
    gap: 4,
  },
  label: {
    textAlign: 'center',
  },
  bar: {
    flexDirection: 'row',
    height: 6,
    gap: 3,
  },
  emptyBar: {
    borderRadius: 3,
    backgroundColor: AuroraColors.surface,
  },
  segment: {
    minWidth: MIN_BAR_WIDTH,
    borderRadius: 3,
  },
  mySegment: {
    backgroundColor: AuroraColors.zoneMine,
  },
  theirSegment: {
    backgroundColor: AuroraColors.zoneRival,
  },
});
