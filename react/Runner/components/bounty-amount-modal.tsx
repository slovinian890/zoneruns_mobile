import { useMemo, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { GradientButton } from '@/components/ui/gradient-button';
import { Input } from '@/components/ui/input';
import { Pressable, TouchableOpacity } from '@/components/ui/pressable';
import { ToastHost } from '@/components/ui/toast-host';
import { AuroraColors, Spacing } from '@/constants/theme';
import { useAndroidKeyboardOverlap } from '@/hooks/use-android-keyboard-overlap';
import { HexCellId } from '@/services/territoryService';
import { formatTiles } from '@/services/tiles';

interface BountyAmountModalProps {
  visible: boolean;
  hexes: HexCellId[];
  myCoins: number;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (totalAmount: number) => void;
}

export default function BountyAmountModal({ visible, onClose, ...form }: BountyAmountModalProps) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      {/* A separate component so the typed amount and the keyboard height start fresh each time it opens. */}
      <BountyForm onClose={onClose} {...form} />
      <ToastHost />
    </Modal>
  );
}

function BountyForm({ hexes, myCoins, busy, onClose, onConfirm }: Omit<BountyAmountModalProps, 'visible'>) {
  const insets = useSafeAreaInsets();
  const keyboardOverlap = useAndroidKeyboardOverlap();
  const [amountText, setAmountText] = useState('');
  const count = hexes.length;

  const amount = useMemo(() => {
    const n = parseInt(amountText, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [amountText]);

  const perHex = count > 0 ? Math.floor(amount / count) : 0;
  const charged = perHex * count;
  const valid = count > 0 && perHex >= 1 && charged <= myCoins;

  const handleConfirm = () => {
    if (!valid) return;
    Keyboard.dismiss();
    onConfirm(amount);
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.overlay, { paddingTop: insets.top }, keyboardOverlap > 0 && { paddingBottom: keyboardOverlap }]}>
      {/* A tap outside the sheet puts the number pad away. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={Keyboard.dismiss} accessible={false} />

      <ThemedView style={styles.modal}>
        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <IconSymbol name="bounty.fill" size={18} color={AuroraColors.primary} />
            <ThemedText type="h3">Set bounty</ThemedText>
          </View>
          <TouchableOpacity
            onPress={onClose}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Close">
            <IconSymbol name="xmark" size={20} color={AuroraColors.textMuted} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.scrollArea}
          contentContainerStyle={styles.content}
          bounces={false}
          keyboardShouldPersistTaps="handled">
          <ThemedText type="body" variant="secondary">
            {count === 1
              ? '1 tile chosen. The runner who clears it gets the coins.'
              : `${count} tiles chosen. The coins are split evenly, and the runner who clears a tile gets its share.`}
          </ThemedText>

          <Input
            icon="coins.fill"
            keyboardType="number-pad"
            // Puts a Done button on top of the iPhone number pad, which has none of its own.
            returnKeyType="done"
            value={amountText}
            onChangeText={setAmountText}
            placeholder="Total coin amount"
            rightElement={
              <ThemedText type="caption" variant="muted" style={styles.suffix}>
                coins
              </ThemedText>
            }
          />

          <View style={styles.previewRow}>
            <IconSymbol name="coins.fill" size={14} color={AuroraColors.accentAmber} />
            <ThemedText type="bodySmall" variant="muted">
              {count > 0 ? `= ${perHex} coins per tile (${charged} in total)` : 'Choose at least one tile'}
            </ThemedText>
          </View>

          {amount > 0 && perHex < 1 && (
            <ThemedText type="caption" lightColor={AuroraColors.danger} darkColor={AuroraColors.danger}>
              That’s too little for {formatTiles(count)}. Each needs at least 1 coin.
            </ThemedText>
          )}
          {charged > myCoins && perHex >= 1 && (
            <ThemedText type="caption" lightColor={AuroraColors.danger} darkColor={AuroraColors.danger}>
              Not enough coins. You have {myCoins}.
            </ThemedText>
          )}
        </ScrollView>

        {/* Outside the scroll area, so it stays in sight above the keyboard however little room is left. */}
        <View style={styles.footer}>
          <GradientButton
            label={charged > 0 ? `Place bounty (${charged} coins)` : 'Place bounty'}
            icon="bounty.fill"
            onPress={handleConfirm}
            disabled={!valid || busy}
            variant="primary"
          />
          <TouchableOpacity style={styles.skipButton} onPress={onClose}>
            <ThemedText type="body" variant="muted">Cancel</ThemedText>
          </TouchableOpacity>
        </View>
      </ThemedView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modal: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingBottom: Spacing.lg,
    flexShrink: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: Spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AuroraColors.border,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  scrollArea: {
    flexGrow: 0,
    flexShrink: 1,
  },
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.md,
    gap: Spacing.md,
  },
  footer: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
  },
  suffix: {
    marginRight: Spacing.md,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  skipButton: {
    paddingVertical: Spacing.sm,
    alignItems: 'center',
  },
});
