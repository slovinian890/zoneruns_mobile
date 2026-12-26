/**
 * The run on the iPhone's lock screen, as a picture to choose a look by. The real
 * card is Swift (targets/live-run/LiveRunWidget.swift). Keep the two alike.
 */
import { useId } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, G, LinearGradient, Path, Polygon, Stop } from 'react-native-svg';

import { IconSymbol } from '@/components/ui/icon-symbol';
import { AuroraColors, BorderRadius } from '@/constants/theme';
import type { TileLook } from '@/constants/hex-skins';
import type { SampleRun } from '@/hooks/use-sample-run';
import type { LockScreenLook } from '@/services/appSettings';
import { TRAIL_STEPS } from '@/services/liveRunActivity';
import { CARD_MAP, type CardMap } from '@/services/runCardMap';

const HEXAGON = '50,2 91.6,26 91.6,74 50,98 8.4,74 8.4,26';
/** The way back is mostly done on the picture. */
const SAMPLE_STEPS = 11;

/** Black or white, whichever is easier to read on the color. */
function inkOn(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.45 ? AuroraColors.onPrimary : '#FFFFFF';
}

function TileBadge({ tiles, colors, size }: { tiles: number; colors: string[]; size: number }) {
  const id = useId();
  const ink = { color: colors.length === 1 ? inkOn(colors[0]) : AuroraColors.onPrimary };
  return (
    <View style={[styles.badge, { width: size, height: size * 1.1 }]}>
      <Svg width={size * 1.1} height={size * 1.1} viewBox="0 0 100 100" style={styles.badgeShape}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            {[colors[0], ...colors.slice(1), ...(colors.length === 1 ? colors : [])].map((color, i, all) => (
              <Stop key={i} offset={i / (all.length - 1)} stopColor={color} />
            ))}
          </LinearGradient>
        </Defs>
        <Polygon points={HEXAGON} fill={`url(#${id})`} />
      </Svg>
      <Text style={[styles.badgeNumber, ink, { fontSize: size * 0.36, lineHeight: size * 0.4 }]} allowFontScaling={false}>{tiles}</Text>
      <Text style={[styles.badgeWord, ink, { fontSize: Math.max(9, size * 0.17) }]} allowFontScaling={false}>tiles</Text>
    </View>
  );
}

function Numbers({ sample, size, unit }: { sample: SampleRun; size: number; unit: string }) {
  return (
    <View style={styles.numbers}>
      <Text style={[styles.distance, { fontSize: size, lineHeight: size * 1.12 }]} allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit>
        {sample.distance}
        <Text style={[styles.muted, { fontSize: size * 0.42 }]}> km</Text>
      </Text>
      <Text style={styles.time} allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit>
        {sample.time}
        <Text style={styles.muted}>  ·  </Text>
        {sample.pace}
        <Text style={styles.muted}>{unit}</Text>
      </Text>
    </View>
  );
}

function Trail({ color }: { color: string }) {
  return (
    <View style={styles.trail}>
      {Array.from({ length: TRAIL_STEPS }, (_, step) => (
        <Svg key={step} width={14} height={15} viewBox="0 0 100 100">
          <Polygon points={HEXAGON} fill={step < SAMPLE_STEPS ? color : AuroraColors.surfaceStrong} />
        </Svg>
      ))}
      <IconSymbol name="flag.fill" size={13} color={AuroraColors.text} />
    </View>
  );
}

const Hint = ({ text }: { text: string }) => (
  <View style={styles.hint}>
    <IconSymbol name="arrow.clockwise" size={13} color={AuroraColors.text} />
    <Text style={styles.hintText} allowFontScaling={false} numberOfLines={1}>{text}</Text>
  </View>
);

export function CardMapPicture({ map }: { map: CardMap | null }) {
  const { width, height } = CARD_MAP;
  return (
    <View style={styles.map}>
      {map ? (
        <>
          <Svg width={width} height={height}>
            <G strokeLinecap="round" strokeLinejoin="round">
              {map.shapes.map(({ color, opacity, lineWidth, lines }, i) => (
                <Path
                  key={i}
                  d={lines.map((line) => `M${line.map((n) => Math.round(n * 10) / 10).join(' ')}`).join('')}
                  opacity={opacity}
                  fill={lineWidth ? 'none' : color}
                  stroke={lineWidth ? color : 'none'}
                  strokeWidth={lineWidth}
                />
              ))}
            </G>
          </Svg>
          <Text style={styles.credit} allowFontScaling={false}>© OpenStreetMap</Text>
        </>
      ) : (
        <IconSymbol name="map.fill" size={26} color={AuroraColors.textMuted} />
      )}
    </View>
  );
}

interface LockCardProps {
  look: LockScreenLook;
  sample: SampleRun;
  map: CardMap | null;
  tileLook: TileLook;
}

export function LockCard({ look, sample, map, tileLook: { colors, color } }: LockCardProps) {
  const tiles = sample.crossed.length;
  if (look === 'map') {
    return (
      <View style={[styles.card, styles.row]}>
        <View style={styles.left}>
          <View style={styles.row}>
            <TileBadge tiles={tiles} colors={colors} size={44} />
            <Numbers sample={sample} size={26} unit="/km" />
          </View>
          <View style={styles.push} />
          <Hint text="640 m to start" />
          <View style={[styles.button, styles.wideButton]}>
            <IconSymbol name="pause.fill" size={13} color={AuroraColors.text} />
            <Text style={styles.hintText} allowFontScaling={false}>Pause</Text>
          </View>
        </View>
        <CardMapPicture map={map} />
      </View>
    );
  }
  return (
    <View style={[styles.card, styles.stack]}>
      <View style={styles.row}>
        <TileBadge tiles={tiles} colors={colors} size={62} />
        <Numbers sample={sample} size={40} unit=" per km" />
        <View style={[styles.button, styles.roundButton]}>
          <IconSymbol name="pause.fill" size={19} color={AuroraColors.text} />
        </View>
      </View>
      <Trail color={color} />
      <Hint text="640 m back to your start" />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 24, paddingVertical: 12, paddingHorizontal: 14, backgroundColor: AuroraColors.bg },
  stack: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  left: { flex: 1, height: CARD_MAP.height, gap: 6 },
  push: { flex: 1 },
  badge: { alignItems: 'center', justifyContent: 'center' },
  badgeShape: { position: 'absolute' },
  badgeNumber: { fontWeight: '700', fontVariant: ['tabular-nums'] },
  badgeWord: { fontWeight: '600', marginTop: -2 },
  numbers: { flex: 1 },
  distance: { fontWeight: '700', fontVariant: ['tabular-nums'], color: AuroraColors.text },
  muted: { fontWeight: '400', color: AuroraColors.textMuted },
  time: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'], color: AuroraColors.text },
  trail: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hint: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hintText: { fontSize: 14, fontWeight: '600', color: AuroraColors.text },
  button: { alignItems: 'center', justifyContent: 'center', borderRadius: BorderRadius.full, backgroundColor: AuroraColors.surfaceStrong },
  roundButton: { width: 48, height: 48 },
  wideButton: { flexDirection: 'row', gap: 6, height: 40 },
  map: {
    ...CARD_MAP,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: AuroraColors.mapGround,
  },
  credit: { position: 'absolute', left: 7, bottom: 4, fontSize: 7, color: 'rgba(255, 255, 255, 0.6)' },
});
