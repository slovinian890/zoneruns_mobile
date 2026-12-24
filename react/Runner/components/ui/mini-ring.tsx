import Svg, { Circle } from 'react-native-svg';

import { AuroraColors } from '@/constants/theme';

interface MiniRingProps {
  /** 0 to 1 */
  fraction: number;
  size?: number;
}

/** A goal ring small enough to stand next to a line of text. */
export function MiniRing({ fraction, size = 18 }: MiniRingProps) {
  const strokeWidth = size / 5;
  const radius = (size - strokeWidth) / 2;
  const length = 2 * Math.PI * radius;
  const circle = { cx: size / 2, cy: size / 2, r: radius, stroke: AuroraColors.zoneMine, strokeWidth, fill: 'none' };
  return (
    // A stroke starts at 3 o'clock, so a quarter turn back puts it at 12.
    <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
      <Circle {...circle} strokeOpacity={0.25} />
      {fraction > 0 && (
        <Circle {...circle} strokeLinecap="round" strokeDasharray={length} strokeDashoffset={length * (1 - Math.min(1, fraction))} />
      )}
    </Svg>
  );
}
