import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated from 'react-native-reanimated';

import { HeroSprite } from '@/components/hero-sprite';
import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Pressable } from '@/components/ui/pressable';
import { HERO_TIER_COUNT } from '@/constants/hero-sprites';
import { getHeroTraits } from '@/constants/hero-traits';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import * as Haptics from '@/services/haptics';
import { RARITY_COLORS } from '@/services/heroesService';
import type { MyHero } from '@/services/supabase';

const TILE_WIDTH = 78;
const TILE_GAP = 8;

interface HeroRosterProps {
  heroes: MyHero[];
  selectedId: string;
  onSelect: (hero: MyHero) => void;
  /** Two on tall phones, one where space is tight. */
  rows: number;
}

function RosterTile({ hero, selected, onPress }: { hero: MyHero; selected: boolean; onPress: () => void }) {
  const [pressed, setPressed] = useState(false);
  const rarityColor = RARITY_COLORS[hero.rarity] ?? AuroraColors.textMuted;
  const { accent } = getHeroTraits(hero.slug);
  const status = hero.owned ? `level ${hero.tier ?? 1}` : `locked, ${hero.unlock_cost} coins`;

  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`${hero.name}, ${status}${hero.is_active ? ', your active hero' : ''}`}>
      <Animated.View
        style={[
          styles.tile,
          { borderColor: selected ? rarityColor : AuroraColors.border },
          {
            transform: [{ scale: pressed ? 0.95 : 1 }],
            transitionProperty: 'transform',
            transitionDuration: '120ms',
            transitionTimingFunction: 'ease-out',
          },
        ]}>
        <LinearGradient
          colors={['transparent', accent + (hero.owned ? '59' : '14')]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        {/* Locked heroes show the shape of what they become, not the humble start. */}
        <HeroSprite
          slug={hero.slug}
          tier={hero.owned ? hero.tier ?? 1 : HERO_TIER_COUNT}
          size={58}
          animated={hero.owned}
          locked={!hero.owned}
        />
        <View style={styles.status}>
          {!hero.owned && <IconSymbol name="lock.fill" size={10} color={AuroraColors.textMuted} />}
          <ThemedText type="caption" variant={hero.owned ? 'primary' : 'secondary'} style={styles.statusText} maxFontSizeMultiplier={1.2}>
            {hero.owned ? `Lv ${hero.tier ?? 1}` : hero.unlock_cost}
          </ThemedText>
        </View>
        {hero.is_active && (
          <View style={styles.activeBadge}>
            <IconSymbol name="star.fill" size={9} color={AuroraColors.onPrimary} />
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

/** Every hero side by side, like picking a character in a game. */
export function HeroRoster({ heroes, selectedId, onSelect, rows }: HeroRosterProps) {
  const scroll = useRef<ScrollView>(null);
  const columns: MyHero[][] = [];
  heroes.forEach((hero, i) => {
    if (i % rows === 0) columns.push([]);
    columns[columns.length - 1].push(hero);
  });

  // Open on the hero that's on stage; after that, scrolling is up to the user.
  const [openingColumn] = useState(() => columns.findIndex((column) => column.some((h) => h.hero_id === selectedId)));
  useEffect(() => {
    if (openingColumn > 2) scroll.current?.scrollTo({ x: (openingColumn - 1.5) * (TILE_WIDTH + TILE_GAP), animated: false });
  }, [openingColumn]);

  return (
    <ScrollView
      ref={scroll}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}
      contentContainerStyle={styles.content}>
      {columns.map((column) => (
        <View key={column[0].hero_id} style={styles.column}>
          {column.map((hero) => (
            <RosterTile
              key={hero.hero_id}
              hero={hero}
              selected={hero.hero_id === selectedId}
              onPress={() => {
                Haptics.selectionAsync();
                onSelect(hero);
              }}
            />
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  content: { paddingHorizontal: Spacing.md, gap: TILE_GAP },
  column: { gap: TILE_GAP },
  tile: {
    width: TILE_WIDTH,
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 6,
    gap: 4,
    borderRadius: BorderRadius.large,
    borderWidth: 1.5,
    overflow: 'hidden',
    backgroundColor: AuroraColors.surfaceSolid,
  },
  status: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statusText: { fontVariant: ['tabular-nums'] },
  activeBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 17,
    height: 17,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.primary,
  },
});
