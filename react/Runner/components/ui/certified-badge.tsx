import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

/** Shown after the name of everyone with Premium. Plain SVG, so it also shows up in shared pictures. */
export function CertifiedBadge({ size = 14 }: { size?: number }) {
  return (
    <View accessible accessibilityRole="image" accessibilityLabel="Certified">
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Defs>
          <LinearGradient id="certified" x1="0" y1="0" x2="1" y2="1">
            <Stop offset={0} stopColor="#FFE7B0" />
            <Stop offset={0.5} stopColor="#F7C056" />
            <Stop offset={1} stopColor="#E08E2B" />
          </LinearGradient>
        </Defs>
        <Path
          d="M10.4 1.4a3.2 3.2 0 0 1 3.2 0l6.6 3.8a3.2 3.2 0 0 1 1.6 2.8v8a3.2 3.2 0 0 1-1.6 2.8l-6.6 3.8a3.2 3.2 0 0 1-3.2 0l-6.6-3.8A3.2 3.2 0 0 1 2.2 16V8a3.2 3.2 0 0 1 1.6-2.8Z"
          fill="url(#certified)"
        />
        <Path d="M7.4 12.4l3.2 3.2 6.2-6.6" fill="none" stroke="#2A1A05" strokeWidth={2.7} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </View>
  );
}
