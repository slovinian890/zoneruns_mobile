import { useState, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Polygon, Rect, Stop } from 'react-native-svg';

import { HeroSprite } from '@/components/hero-sprite';
import type { Look } from '@/components/profile/customize-look';
import { ThemedText } from '@/components/themed-text';
import { Avatar } from '@/components/ui/avatar';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { FRAME_SCALE, NO_FRAME } from '@/constants/avatar-frames';
import { BANNER_THEME_COLORS } from '@/constants/banner-themes';
import { HEX_SKIN_STOPS } from '@/constants/hex-skins';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import type { LockScreenLook } from '@/services/appSettings';
import * as Haptics from '@/services/haptics';
import type { BannerTheme, LookChanges, PhotoFrame } from '@/services/profileLookService';
import type { MyHero, PremiumHexSkin } from '@/services/supabase';
import { TRAIL_COLORS } from '@/services/trailColorService';

const SKINS: { skin: PremiumHexSkin; name: string }[] = [
  { skin: 'solid', name: 'Trail color' },
  { skin: 'rainbow', name: 'Rainbow' },
  { skin: 'gold', name: 'Gold' },
  { skin: 'sparkle', name: 'Sparkle' },
];
const LOCK_LOOKS: { look: LockScreenLook; name: string; icon: IconSymbolName }[] = [
  { look: 'trail', name: 'Tile trail', icon: 'hexagon.fill' },
  { look: 'map', name: 'Map', icon: 'map.fill' },
];
const DOT_COLUMNS = 5;
const DOT_CELL = 48;
const FRAMED_PHOTO_SIZE = 56;

interface OptionProps {
  /** Read out by screen readers, price included. */
  label: string;
  selected?: boolean;
  onPress: () => void;
  /** Its cell in the grid. */
  style?: ViewStyle;
  children: ReactNode;
}

function Option({ label, selected, onPress, style, children }: OptionProps) {
  const [pressed, setPressed] = useState(false);
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={style}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}>
      <Animated.View
        style={[
          styles.option,
          {
            transform: [{ scale: pressed ? 0.96 : 1 }],
            transitionProperty: 'transform',
            transitionDuration: '120ms',
            transitionTimingFunction: 'ease-out',
          },
        ]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

interface LabelledOptionProps extends OptionProps {
  name: string;
  /** What it takes to use it, such as "100 coins". */
  price?: string;
}

/** An option in a two-column grid, with its name under it. */
function LabelledOption({ name, price, selected, children, ...option }: LabelledOptionProps) {
  return (
    <Option {...option} selected={selected} style={styles.halfCell}>
      <View style={[styles.tile, selected && styles.selected]}>
        {children}
        <ThemedText type="bodySmall" style={styles.centered}>{name}</ThemedText>
        {price && <ThemedText type="caption" variant="secondary" style={styles.centered}>{price}</ThemedText>}
      </View>
    </Option>
  );
}

interface OptionsProps {
  look: Look;
  onPick: (pick: LookChanges) => void;
}

export function TrailOptions({ look, onPick }: OptionsProps) {
  const isSelected = (hex: string) => hex.toLowerCase() === look.trailColor.toLowerCase();
  return (
    <View style={styles.trail}>
      <View style={styles.dots}>
        {TRAIL_COLORS.map(({ name, hex }) => (
          <Option key={hex} label={name} selected={isSelected(hex)} onPress={() => onPick({ trailColor: hex })}>
            <View style={[styles.dotRing, isSelected(hex) && styles.selected]}>
              <View style={[styles.dot, { backgroundColor: hex }]} />
            </View>
          </Option>
        ))}
      </View>
      <ThemedText type="bodySmall" variant="secondary" style={styles.centered}>
        {TRAIL_COLORS.find(({ hex }) => isSelected(hex))?.name ?? 'Your own color'}
      </ThemedText>
    </View>
  );
}

function SkinHex({ skin, color }: { skin: PremiumHexSkin; color: string }) {
  const stops = skin === 'solid' ? [color, color] : HEX_SKIN_STOPS[skin];
  return (
    <Svg width={56} height={50} viewBox="0 0 100 88">
      <Defs>
        <LinearGradient id={`skin-${skin}`} x1="0" y1="0" x2="1" y2="1">
          {stops.map((stop, i) => (
            <Stop key={i} offset={i / (stops.length - 1)} stopColor={stop} />
          ))}
        </LinearGradient>
      </Defs>
      <Polygon points="99,44 74.5,86.4 25.5,86.4 1,44 25.5,1.6 74.5,1.6" fill={`url(#skin-${skin})`} />
    </Svg>
  );
}

export function SkinOptions({ look, onPick, isPremium }: OptionsProps & { isPremium: boolean }) {
  return (
    <View style={styles.grid}>
      {SKINS.map(({ skin, name }) => {
        const price = skin !== 'solid' && !isPremium ? 'Premium' : undefined;
        return (
          <LabelledOption
            key={skin}
            name={name}
            price={price}
            label={price ? `${name}, ${price}` : name}
            selected={skin === look.hexSkin}
            onPress={() => onPick({ hexSkin: skin })}>
            <SkinHex skin={skin} color={look.trailColor} />
          </LabelledOption>
        );
      })}
    </View>
  );
}

function BannerSwatch({ slug }: { slug: string }) {
  const [top, bottom] = BANNER_THEME_COLORS[slug] ?? [AuroraColors.zoneNeutral, AuroraColors.mapBase];
  return (
    <View style={styles.swatch}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={`banner-${slug}`} x1="0" y1="0" x2="0" y2="1">
            <Stop offset={0} stopColor={top} />
            <Stop offset={1} stopColor={bottom} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#banner-${slug})`} />
      </Svg>
    </View>
  );
}

function bannerPrice({ owned, premiumOnly, coinCost }: BannerTheme, isPremium: boolean): string | undefined {
  if (premiumOnly) return isPremium ? undefined : 'Premium';
  return owned ? undefined : `${coinCost} coins`;
}

export function BannerOptions({ look, onPick, themes, isPremium }: OptionsProps & { themes: BannerTheme[]; isPremium: boolean }) {
  return (
    <View style={styles.grid}>
      {themes.map((theme) => {
        const price = bannerPrice(theme, isPremium);
        return (
          <LabelledOption
            key={theme.slug}
            name={theme.name}
            price={price}
            label={price ? `${theme.name}, ${price}` : theme.name}
            selected={theme.slug === look.banner}
            onPress={() => onPick({ banner: theme.slug })}>
            <BannerSwatch slug={theme.slug} />
          </LabelledOption>
        );
      })}
    </View>
  );
}

function framePrice({ owned, coinCost }: PhotoFrame, isPremium: boolean): string | undefined {
  if (isPremium) return owned ? undefined : `${coinCost} coins`;
  return owned ? 'Premium' : `Premium + ${coinCost} coins`;
}

interface FrameOptionsProps extends OptionsProps {
  frames: PhotoFrame[];
  photo: string | null;
  isPremium: boolean;
}

/** They stand still here. The preview above shows the picked one moving. */
export function FrameOptions({ look, onPick, frames, photo, isPremium }: FrameOptionsProps) {
  const pictureOf = (frame?: string) => (
    <View style={styles.framed}>
      <Avatar uri={photo} size={FRAMED_PHOTO_SIZE} frame={frame} />
    </View>
  );
  return (
    <View style={styles.grid}>
      <LabelledOption name="No frame" label="No frame" selected={look.frame === NO_FRAME} onPress={() => onPick({ frame: NO_FRAME })}>
        {pictureOf()}
      </LabelledOption>
      {frames.map((frame) => {
        const price = framePrice(frame, isPremium);
        return (
          <LabelledOption
            key={frame.slug}
            name={frame.name}
            price={price}
            label={price ? `${frame.name}, ${price}` : frame.name}
            selected={frame.slug === look.frame}
            onPress={() => onPick({ frame: frame.slug })}>
            {pictureOf(frame.slug)}
          </LabelledOption>
        );
      })}
    </View>
  );
}

interface LockOptionsProps {
  look: LockScreenLook;
  onPick: (look: LockScreenLook) => void;
  isPremium: boolean;
}

export function LockOptions({ look: current, onPick, isPremium }: LockOptionsProps) {
  return (
    <View style={styles.trail}>
      <View style={styles.grid}>
        {LOCK_LOOKS.map(({ look, name, icon }) => {
          const price = look === 'map' && !isPremium ? 'Premium' : undefined;
          return (
            <LabelledOption
              key={look}
              name={name}
              price={price}
              label={price ? `${name}, ${price}` : name}
              selected={look === current}
              onPress={() => onPick(look)}>
              <View style={styles.lockIcon}>
                <IconSymbol name={icon} size={26} color={AuroraColors.text} />
              </View>
            </LabelledOption>
          );
        })}
      </View>
      <ThemedText type="bodySmall" variant="secondary" style={styles.centered}>
        On your lock screen while you run. Only you see it.
      </ThemedText>
    </View>
  );
}

export function HeroOptions({ look, onPick, heroes, onMore }: OptionsProps & { heroes: MyHero[]; onMore: () => void }) {
  return (
    <View style={styles.grid}>
      {heroes
        .filter(({ owned }) => owned)
        .map(({ hero_id, slug, name, tier }) => (
          <LabelledOption
            key={hero_id}
            name={name}
            label={name}
            selected={hero_id === look.heroId}
            onPress={() => onPick({ heroId: hero_id })}>
            <HeroSprite slug={slug} tier={tier ?? 1} size={64} />
          </LabelledOption>
        ))}
      <LabelledOption name="More heroes" label="More heroes" onPress={onMore}>
        <View style={styles.more}>
          <IconSymbol name="plus" size={22} color={AuroraColors.text} />
        </View>
      </LabelledOption>
    </View>
  );
}

const styles = StyleSheet.create({
  // Fills its cell, so tiles in one row are equally tall when a name wraps.
  option: { flexGrow: 1 },
  centered: { textAlign: 'center' },
  trail: { gap: Spacing.md },
  dots: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignSelf: 'center',
    gap: Spacing.sm,
    maxWidth: DOT_COLUMNS * DOT_CELL + (DOT_COLUMNS - 1) * Spacing.sm,
  },
  dotRing: {
    width: DOT_CELL,
    height: DOT_CELL,
    borderRadius: BorderRadius.full,
    borderWidth: 2,
    borderColor: AuroraColors.transparent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 36, height: 36, borderRadius: BorderRadius.full },
  selected: { borderColor: AuroraColors.primary },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -Spacing.xs, rowGap: Spacing.sm },
  halfCell: { width: '50%', paddingHorizontal: Spacing.xs },
  tile: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    padding: Spacing.sm,
    borderRadius: BorderRadius.large,
    borderWidth: 2,
    borderColor: AuroraColors.transparent,
    backgroundColor: AuroraColors.surface,
  },
  swatch: { alignSelf: 'stretch', height: 56, borderRadius: BorderRadius.small, overflow: 'hidden' },
  // Room for the frame, which reaches past the photo.
  framed: { padding: (FRAMED_PHOTO_SIZE * (FRAME_SCALE - 1)) / 2 },
  lockIcon: { height: 44, justifyContent: 'center' },
  more: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
});
