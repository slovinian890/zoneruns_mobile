import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { TAB_BAR_HEIGHT } from '@/components/ui/floating-tab-bar';
import { GradientButton } from '@/components/ui/gradient-button';
import { AuroraColors, Spacing } from '@/constants/theme';

interface BountySelectionBarProps {
  count: number;
  /** Why the last tap didn't select anything, if it didn't. */
  problem: string | null;
  onSetBounty: () => void;
}

/** Sits over the bottom of the battle map while hexes are being picked for a bounty. */
export default function BountySelectionBar({ count, problem, onSetBounty }: BountySelectionBarProps) {
  const insets = useSafeAreaInsets();
  const hint = count === 0 ? "Tap one or more opponents' hexes." : 'Tap more to add, or tap again to remove.';

  return (
    <View style={[styles.bar, { paddingBottom: TAB_BAR_HEIGHT + insets.bottom + Spacing.lg }]}>
      <View style={styles.texts} accessibilityLiveRegion="polite">
        <ThemedText type="bodyBold">
          {count} {count === 1 ? 'hex' : 'hexes'} selected
        </ThemedText>
        {problem ? (
          <ThemedText type="caption" lightColor={AuroraColors.danger} darkColor={AuroraColors.danger}>
            {problem}
          </ThemedText>
        ) : (
          <ThemedText type="caption" variant="secondary">
            {hint}
          </ThemedText>
        )}
      </View>

      <GradientButton
        label="Set bounty"
        icon="bounty.fill"
        onPress={onSetBounty}
        disabled={count === 0}
        variant="primary"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.md,
    // Solid, not glass: the map behind is light and would wash out the text.
    backgroundColor: AuroraColors.surfaceSolid,
    borderTopWidth: 1,
    borderTopColor: AuroraColors.border,
  },
  texts: {
    flex: 1,
    gap: 2,
  },
});
