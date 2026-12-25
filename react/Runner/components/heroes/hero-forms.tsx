import { StyleSheet, View } from 'react-native';

import { HeroSprite } from '@/components/hero-sprite';
import { ThemedText } from '@/components/themed-text';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius } from '@/constants/theme';
import * as Haptics from '@/services/haptics';

const MILESTONES = [1, 5, 10, 15];

interface HeroFormsProps {
  slug: string;
  /** The level it's at now, or null while it's locked. */
  ownedTier: number | null;
  /** The form on stage, or null when that's a locked hero's silhouette. */
  shownTier: number | null;
  onPreview: (tier: number) => void;
}

/** What this hero looks like as it levels up. Tap a form to see it on stage. */
export function HeroForms({ slug, ownedTier, shownTier, onPreview }: HeroFormsProps) {
  const tiers = [...new Set(ownedTier === null ? MILESTONES : [...MILESTONES, ownedTier])].sort((a, b) => a - b);

  return (
    <View style={styles.row}>
      {tiers.map((tier) => {
        const isShown = tier === shownTier;
        const isReached = ownedTier !== null && tier <= ownedTier;
        const label = tier === ownedTier ? 'Now' : `Lv ${tier}`;
        return (
          <Pressable
            key={tier}
            onPress={() => {
              Haptics.selectionAsync();
              onPreview(tier);
            }}
            style={[styles.form, isShown && styles.formShown]}
            accessibilityRole="button"
            accessibilityState={{ selected: isShown }}
            accessibilityLabel={tier === ownedTier ? `Current form, level ${tier}` : `Preview level ${tier}`}>
            <View style={!isReached && !isShown && styles.unreached}>
              <HeroSprite slug={slug} tier={tier} size={40} />
            </View>
            <ThemedText type="caption" variant={isShown ? 'primary' : 'secondary'} style={styles.label} maxFontSizeMultiplier={1.2}>
              {label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  form: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: 6,
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: AuroraColors.surface,
  },
  formShown: { borderColor: AuroraColors.primary },
  unreached: { opacity: 0.55 },
  label: { fontVariant: ['tabular-nums'] },
});
