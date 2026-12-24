import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui/button';
import { AuroraColors, Spacing } from '@/constants/theme';

interface PickingSheetProps {
  count: number;
  /** Why the last tap didn't select anything, if it didn't. */
  problem: string | null;
  onCancel: () => void;
  onDone: () => void;
}

/** At the bottom of the map while tiles are being picked for a bounty. */
export function PickingSheet({ count, problem, onCancel, onDone }: PickingSheetProps) {
  const hint = count === 0 ? 'Tap tiles that belong to your rivals.' : 'Tap more to add them, or tap one again to take it out.';
  return (
    <>
      <View accessibilityLiveRegion="polite">
        <ThemedText type="bodyBold" style={styles.title}>
          {count} {count === 1 ? 'tile' : 'tiles'} selected
        </ThemedText>
        <ThemedText
          type="bodySmall"
          variant="secondary"
          lightColor={problem ? AuroraColors.danger : undefined}
          darkColor={problem ? AuroraColors.danger : undefined}>
          {problem ?? hint}
        </ThemedText>
      </View>
      <View style={styles.actions}>
        <Button label="Set bounty" icon="bounty.fill" onPress={onDone} disabled={count === 0} style={styles.main} />
        <Button label="Cancel" variant="secondary" onPress={onCancel} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 17 },
  actions: { flexDirection: 'row', gap: Spacing.sm },
  main: { flex: 1 },
});
