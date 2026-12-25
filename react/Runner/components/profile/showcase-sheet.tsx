import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PillButton } from '@/components/profile/pill-button';
import { RunHex, showcaseItemName, ShowcaseThing } from '@/components/profile/showcase-card';
import { ThemedText } from '@/components/themed-text';
import { DragDismissSheet } from '@/components/ui/drag-dismiss-sheet';
import { Pressable } from '@/components/ui/pressable';
import { AuroraColors, BorderRadius, Spacing } from '@/constants/theme';
import * as Haptics from '@/services/haptics';
import type { ProfileCard, ShowcaseItem } from '@/services/profileCardService';
import { MAX_SHOWCASE_ITEMS, setMyShowcase } from '@/services/profileLookService';
import { formatKm, formatPace } from '@/services/runProgress';
import type { MyHero, ShowcaseRef } from '@/services/supabase';
import { showError } from '@/services/toast';

interface Choice extends ShowcaseRef {
  caption: string;
  label: string;
  picture: React.ReactNode;
}

const isSame = (a: ShowcaseRef, b: ShowcaseRef) => a.kind === b.kind && a.id === b.id;

/** Adds a pin at the end or takes it off. With no place left, nothing changes. */
export function togglePin(pins: ShowcaseRef[], { kind, id }: ShowcaseRef): ShowcaseRef[] {
  if (pins.some((pin) => isSame(pin, { kind, id }))) return pins.filter((pin) => !isSame(pin, { kind, id }));
  return pins.length < MAX_SHOWCASE_ITEMS ? [...pins, { kind, id }] : pins;
}

const choiceFromItem = (item: ShowcaseItem): Choice => ({
  kind: item.kind,
  id: item.id,
  caption: item.kind === 'badge' ? item.title : item.kind === 'hero' ? item.name : 'Pinned run',
  label: showcaseItemName(item),
  picture: <ShowcaseThing item={item} />,
});

function runChoices({ longest_run, best_pace, most_tiles }: ProfileCard['bests']): Choice[] {
  const runs = [
    longest_run && { id: longest_run.run_id, caption: 'Longest', value: formatKm(longest_run.km), unit: 'km' },
    best_pace && { id: best_pace.run_id, caption: 'Fastest', value: formatPace(best_pace.seconds_per_km), unit: '/km' },
    most_tiles && { id: most_tiles.run_id, caption: 'Most tiles', value: String(most_tiles.tiles), unit: most_tiles.tiles === 1 ? 'tile' : 'tiles' },
  ].filter((run) => run !== null);

  return runs
    .filter((run, i) => runs.findIndex(({ id }) => id === run.id) === i)
    .map(({ id, caption, value, unit }) => ({
      kind: 'run',
      id,
      caption,
      label: `${caption} run, ${value} ${unit}`,
      picture: <RunHex value={value} unit={unit} />,
    }));
}

function choiceGroups(card: ProfileCard, heroes: MyHero[]) {
  const badges = card.badges.map((badge) => choiceFromItem({ ...badge, kind: 'badge' }));
  const ownedHeroes = heroes
    .filter((hero) => hero.owned)
    .map(({ hero_id, slug, name, rarity, tier }) =>
      choiceFromItem({ kind: 'hero', id: hero_id, slug, name, rarity, tier: tier ?? 1 }),
    );

  return [
    { title: 'Badges', kind: 'badge', choices: badges },
    { title: 'Heroes', kind: 'hero', choices: ownedHeroes },
    { title: 'Runs', kind: 'run', choices: runChoices(card.bests) },
  ]
    .map(({ title, kind, choices }) => ({
      title,
      choices: [
        ...choices,
        // A pinned run may no longer be a best. Without a cell here it would hold a place nobody can free.
        ...card.showcase
          .filter((item) => item.kind === kind && !choices.some((choice) => isSame(choice, item)))
          .map(choiceFromItem),
      ],
    }))
    .filter(({ choices }) => choices.length > 0);
}

interface ChoiceCellProps {
  choice: Choice;
  /** Its number in the row, from 1. 0 when it isn't pinned. */
  place: number;
  disabled: boolean;
  onPress: () => void;
}

function ChoiceCell({ choice, place, disabled, onPress }: ChoiceCellProps) {
  const [pressed, setPressed] = useState(false);
  const isPinned = place > 0;
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      disabled={disabled}
      style={styles.cell}
      accessibilityRole="button"
      accessibilityLabel={isPinned ? `${choice.label}, number ${place}` : choice.label}
      accessibilityState={{ selected: isPinned, disabled }}>
      <Animated.View
        style={[
          styles.choice,
          isPinned && styles.pinned,
          disabled && styles.disabled,
          {
            transform: [{ scale: pressed ? 0.96 : 1 }],
            transitionProperty: 'transform',
            transitionDuration: '120ms',
            transitionTimingFunction: 'ease-out',
          },
        ]}>
        {choice.picture}
        <ThemedText type="caption" variant="secondary" numberOfLines={2} style={styles.caption}>
          {choice.caption}
        </ThemedText>
        {isPinned && (
          <View style={styles.place}>
            <ThemedText type="caption" allowFontScaling={false} style={styles.placeText}>{place}</ThemedText>
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

interface ShowcaseSheetProps {
  visible: boolean;
  card: ProfileCard;
  heroes: MyHero[];
  onClose: () => void;
  /** After the server has saved it. Closing the sheet is up to the caller, and Save stays busy until this is done. */
  onSaved: () => Promise<void>;
}

/** Where a runner picks what their showcase holds. */
export function ShowcaseSheet({ visible, card, heroes, onClose, onSaved }: ShowcaseSheetProps) {
  const insets = useSafeAreaInsets();
  const [pins, setPins] = useState<ShowcaseRef[]>(card.showcase);
  const [isSaving, setIsSaving] = useState(false);

  // Every opening starts from what's saved. A card that reloads while it's open doesn't undo the picks.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setPins(card.showcase);
  }

  const toggle = (choice: Choice) => {
    Haptics.selectionAsync();
    setPins((current) => togglePin(current, choice));
  };

  const save = async () => {
    setIsSaving(true);
    const saved = await setMyShowcase(pins.map(({ kind, id }) => ({ kind, id })));
    if (saved) await onSaved();
    setIsSaving(false);
    if (!saved) showError('Your showcase wasn’t saved', 'Check your internet and try again.');
  };

  return (
    <DragDismissSheet
      visible={visible}
      onClose={onClose}
      contentContainerStyle={[styles.content, { paddingBottom: Spacing.md + insets.bottom }]}
      header={
        <View style={styles.header}>
          <ThemedText type="h3" accessibilityRole="header" style={styles.title}>Showcase</ThemedText>
          <PillButton label="Save" tone="light" busy={isSaving} onPress={save} />
        </View>
      }>
      <ThemedText type="bodySmall" variant="secondary">
        {`Pick up to ${MAX_SHOWCASE_ITEMS} things you are proud of.`}
      </ThemedText>
      {choiceGroups(card, heroes).map(({ title, choices }) => (
        <View key={title} style={styles.group}>
          <ThemedText type="bodyBold" accessibilityRole="header">{title}</ThemedText>
          <View style={styles.grid}>
            {choices.map((choice) => {
              const place = pins.findIndex((pin) => isSame(pin, choice)) + 1;
              return (
                <ChoiceCell
                  key={choice.id}
                  choice={choice}
                  place={place}
                  disabled={isSaving || (place === 0 && pins.length >= MAX_SHOWCASE_ITEMS)}
                  onPress={() => toggle(choice)}
                />
              );
            })}
          </View>
        </View>
      ))}
    </DragDismissSheet>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  title: { flex: 1 },
  content: { paddingHorizontal: Spacing.md, paddingTop: Spacing.xs, gap: Spacing.md },
  group: { gap: Spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -Spacing.xs, rowGap: Spacing.sm },
  cell: { width: '33.33%', paddingHorizontal: Spacing.xs },
  choice: {
    flexGrow: 1,
    alignItems: 'center',
    gap: Spacing.xs,
    padding: Spacing.sm,
    borderRadius: BorderRadius.large,
    borderWidth: 2,
    borderColor: AuroraColors.transparent,
    backgroundColor: AuroraColors.surface,
  },
  pinned: { borderColor: AuroraColors.primary },
  disabled: { opacity: 0.4 },
  caption: { textAlign: 'center' },
  place: {
    position: 'absolute',
    top: Spacing.xs,
    right: Spacing.xs,
    width: 20,
    height: 20,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AuroraColors.primary,
  },
  placeText: { color: AuroraColors.onPrimary, fontWeight: '600' },
});
