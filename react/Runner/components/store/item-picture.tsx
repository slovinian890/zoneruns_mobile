import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { HeroSprite } from '@/components/hero-sprite';
import type { StoreItem } from '@/components/store/store-items';
import { Avatar } from '@/components/ui/avatar';
import { BANNER_THEME_COLORS } from '@/constants/banner-themes';
import { FRAME_SCALE } from '@/constants/avatar-frames';
import { AuroraColors, BorderRadius } from '@/constants/theme';

interface ItemPictureProps {
  item: StoreItem;
  /** The runner's own photo, to show a frame on. */
  photo: string | null;
  size: number;
}

/** What an item looks like, small enough for a grid. Frames stand still here. */
export function ItemPicture({ item, photo, size }: ItemPictureProps) {
  if (item.kind === 'hero') return <HeroSprite slug={item.slug} tier={item.hero?.tier ?? 1} size={size} />;
  if (item.kind === 'frame') {
    return (
      <View style={[styles.framed, { width: size, height: size }]}>
        <Avatar uri={photo} size={size / FRAME_SCALE} frame={item.slug} />
      </View>
    );
  }
  const [top, bottom] = BANNER_THEME_COLORS[item.slug] ?? [AuroraColors.zoneNeutral, AuroraColors.mapBase];
  return (
    <View style={[styles.banner, { height: size }]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={`banner-${item.slug}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset={0} stopColor={top} />
            <Stop offset={1} stopColor={bottom} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#banner-${item.slug})`} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  framed: { alignItems: 'center', justifyContent: 'center' },
  banner: { alignSelf: 'stretch', borderRadius: BorderRadius.small, overflow: 'hidden' },
});
