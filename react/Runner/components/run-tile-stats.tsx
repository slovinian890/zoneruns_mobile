import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { StatBlock } from '@/components/ui/stat-block';
import { Spacing } from '@/constants/theme';
import type { ClaimTerritoryResult } from '@/services/supabase';

/** What one competitive run did to the map's tiles: captured, weakened, and how far each weakened one dropped. */
export function RunTileStats({ result }: { result: ClaimTerritoryResult }) {
  const levelDrops = (result.weakened_levels ?? []).map(({ from, to, tiles }) => ({
    label: `Level ${from} → ${to}`,
    tiles,
  }));
  // A hit on a level 1 tile takes it off its owner, so it isn't in weakened_count.
  if (result.neutralized_count) {
    levelDrops.push({ label: 'Level 1 → unclaimed', tiles: result.neutralized_count });
  }

  return (
    <View style={styles.wrap}>
      <StatBlock
        stats={[
          { value: String(result.claimed_hex_count ?? 0), label: 'tiles captured' },
          { value: String(result.weakened_count ?? 0), label: 'tiles weakened' },
        ]}
      />
      {levelDrops.length > 0 && (
        <View style={styles.drops}>
          {levelDrops.map(({ label, tiles }) => (
            <View key={label} style={styles.drop}>
              <ThemedText type="bodySmall" variant="secondary">
                {label}
              </ThemedText>
              <ThemedText type="bodySmall">
                {tiles} {tiles === 1 ? 'tile' : 'tiles'}
              </ThemedText>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: Spacing.md,
  },
  drops: {
    marginTop: Spacing.md,
    gap: Spacing.xs,
  },
  drop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
