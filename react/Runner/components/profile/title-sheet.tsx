import { Fragment } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PillButton } from '@/components/profile/pill-button';
import { ThemedText } from '@/components/themed-text';
import { DragDismissSheet } from '@/components/ui/drag-dismiss-sheet';
import { GlassCard } from '@/components/ui/glass-card';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { listRowDividerStyle } from '@/components/ui/list-row';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import * as Haptics from '@/services/haptics';
import type { RunnerTitle } from '@/services/profileLookService';

interface TitleSheetProps {
  visible: boolean;
  /** Empty until they're loaded. */
  titles: RunnerTitle[];
  isLoading: boolean;
  /** Slug of the title worn now. */
  worn: string | null;
  onClose: () => void;
  /** Null takes the title off. */
  onWear: (title: RunnerTitle | null) => void;
  onRetry: () => void;
}

const shareDone = ({ progress, goal }: RunnerTitle): number => Math.min(1, progress / goal);

/** Earned ones first, then the ones closest to being earned. */
export const sortTitles = (titles: RunnerTitle[]): RunnerTitle[] =>
  [...titles].sort((a, b) => Number(b.earned) - Number(a.earned) || (a.earned ? 0 : shareDone(b) - shareDone(a)));

function TitleRow({ title, isWorn, onPress }: { title: RunnerTitle; isWorn: boolean; onPress: () => void }) {
  const progress = Math.min(title.goal, Math.floor(title.progress));

  return (
    <Pressable
      onPress={onPress}
      disabled={!title.earned}
      accessibilityRole="radio"
      accessibilityState={{ checked: isWorn, disabled: !title.earned }}
      accessibilityLabel={`${title.name}. ${title.requirement}. ${title.earned ? 'Earned' : `${progress} of ${title.goal}`}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.text}>
        <ThemedText type="bodyBold" style={{ color: title.earned ? title.color : AuroraColors.textMuted }}>
          {title.name}
        </ThemedText>
        <ThemedText type="bodySmall" variant="secondary">{title.requirement}</ThemedText>
        {!title.earned && (
          <View style={styles.progress}>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${shareDone(title) * 100}%` }]} />
            </View>
            <ThemedText type="caption" variant="secondary" style={styles.numbers}>
              {progress} of {title.goal}
            </ThemedText>
          </View>
        )}
      </View>
      {title.earned && (
        <View style={[styles.radio, isWorn && styles.radioWorn]}>
          {isWorn && <IconSymbol name="checkmark" size={13} color={AuroraColors.onPrimary} />}
        </View>
      )}
    </Pressable>
  );
}

/** Every title with how far the runner is. Tapping an earned one wears it at once, tapping it again takes it off. */
export function TitleSheet({ visible, titles, isLoading, worn, onClose, onWear, onRetry }: TitleSheetProps) {
  const insets = useSafeAreaInsets();

  const pick = (title: RunnerTitle) => {
    void Haptics.selectionAsync();
    onWear(title.slug === worn ? null : title);
  };

  return (
    <DragDismissSheet
      visible={visible}
      onClose={onClose}
      contentContainerStyle={[styles.content, { paddingBottom: Spacing.md + insets.bottom }]}
      header={
        <View style={styles.header}>
          <ThemedText type="h3" accessibilityRole="header">Titles</ThemedText>
          <ThemedText type="bodySmall" variant="secondary">
            A short name next to your bio, earned by running. Tap one to wear it.
          </ThemedText>
        </View>
      }>
      {titles.length === 0 && isLoading && (
        <View style={styles.noTitles}>
          <ActivityIndicator color={AuroraColors.text} accessibilityLabel="Loading titles" />
        </View>
      )}
      {titles.length === 0 && !isLoading && (
        <View style={styles.noTitles}>
          <ThemedText type="body" variant="secondary">Your titles couldn’t be loaded</ThemedText>
          <PillButton label="Try again" onPress={onRetry} />
        </View>
      )}
      {titles.length > 0 && (
        <GlassCard padding={0}>
          {sortTitles(titles).map((title, i) => (
            <Fragment key={title.slug}>
              {i > 0 && <View style={[listRowDividerStyle, styles.divider]} />}
              <TitleRow title={title} isWorn={title.slug === worn} onPress={() => pick(title)} />
            </Fragment>
          ))}
        </GlassCard>
      )}
    </DragDismissSheet>
  );
}

const styles = StyleSheet.create({
  header: {
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.xs,
  },
  noTitles: {
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.lg,
  },
  divider: {
    marginLeft: Spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 4,
  },
  pressed: {
    opacity: 0.6,
  },
  text: {
    flex: 1,
    gap: 2,
  },
  progress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  track: {
    flex: 1,
    height: 6,
    borderRadius: BorderRadius.full,
    overflow: 'hidden',
    backgroundColor: AuroraColors.surfaceStrong,
  },
  fill: {
    height: 6,
    borderRadius: BorderRadius.full,
    backgroundColor: AuroraColors.textMuted,
  },
  numbers: {
    fontVariant: ['tabular-nums'],
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: AuroraColors.textFaint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioWorn: {
    borderColor: AuroraColors.primary,
    backgroundColor: AuroraColors.primary,
  },
});
