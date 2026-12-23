import { StyleSheet, View } from 'react-native';
import Svg, { Polygon } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { AuroraColors, Spacing } from '@/constants/theme';
import { describeDay, type DayState, type WeekDay } from '@/services/runProgress';

const HEX_WIDTH = 32;
const HEX_HEIGHT = 36;
const STROKE = 2;

/** Corners of a hexagon with a point at the top, starting there. */
const HEX_POINTS = Array.from({ length: 6 }, (_, i) => {
  const angle = (i * Math.PI) / 3 - Math.PI / 2;
  const radius = (HEX_HEIGHT - STROKE) / 2;
  return `${HEX_WIDTH / 2 + radius * Math.cos(angle)},${HEX_HEIGHT / 2 + radius * Math.sin(angle)}`;
}).join(' ');

const HEX_LOOKS: Record<DayState, { fill: string; stroke: string; strokeDasharray?: string }> = {
  ran: { fill: AuroraColors.accentAmber, stroke: AuroraColors.accentAmber },
  open: { fill: 'none', stroke: AuroraColors.accentAmber, strokeDasharray: '4 3' },
  missed: { fill: AuroraColors.surface, stroke: 'none' },
  ahead: { fill: 'none', stroke: AuroraColors.textFaint },
};

const STATE_WORDS: Record<DayState, string> = {
  ran: 'ran',
  open: 'no run yet',
  missed: 'no run',
  ahead: 'still to come',
};

export const getDayLabel = ({ date, state }: WeekDay): string => `${describeDay(date)}, ${STATE_WORDS[state]}`;

export function StreakWeek({ days }: { days: WeekDay[] }) {
  return (
    <View style={styles.row}>
      {days.map((day) => (
        <View key={day.date} style={styles.day} accessible accessibilityLabel={getDayLabel(day)}>
          <Svg width={HEX_WIDTH} height={HEX_HEIGHT}>
            <Polygon points={HEX_POINTS} strokeWidth={STROKE} strokeLinejoin="round" {...HEX_LOOKS[day.state]} />
          </Svg>
          <ThemedText type="caption" variant="secondary" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.3}>
            {day.label}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row' },
  day: { flex: 1, alignItems: 'center', gap: Spacing.xs },
});
