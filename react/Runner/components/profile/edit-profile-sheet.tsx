import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PillButton } from '@/components/profile/pill-button';
import { ThemedText } from '@/components/themed-text';
import { DragDismissSheet } from '@/components/ui/drag-dismiss-sheet';
import { Input } from '@/components/ui/input';
import { AuroraColors, Spacing } from '@/constants/theme';
import type { ProfileCard } from '@/services/profileCardService';
import { updateProfile } from '@/services/profileService';
import { showError } from '@/services/toast';
import { blockedWordsMessage } from '@/services/wordFilter';

export type ProfileTexts = Pick<ProfileCard, 'display_name' | 'username' | 'bio' | 'location'>;

interface EditProfileSheetProps {
  visible: boolean;
  /** What's on the profile now. */
  texts: ProfileTexts;
  onClose: () => void;
  onSaved: (texts: ProfileTexts) => void;
}

type FieldKey = keyof ProfileTexts;

const FIELDS: { key: FieldKey; label: string; input: TextInputProps & { multiline?: boolean } }[] = [
  { key: 'display_name', label: 'Display name', input: { placeholder: 'Your name', maxLength: 50, autoCapitalize: 'words' } },
  { key: 'username', label: 'Username', input: { placeholder: 'Your username', maxLength: 30, autoCapitalize: 'none', autoCorrect: false } },
  { key: 'bio', label: 'Bio', input: { placeholder: 'Early runs, long loops', maxLength: 160, multiline: true } },
  { key: 'location', label: 'Location', input: { placeholder: 'Your town', maxLength: 60, autoCapitalize: 'words' } },
];

const USERNAME_TAKEN = 'Someone already has this username.';

const toDraft = (texts: ProfileTexts): Record<FieldKey, string> => ({
  display_name: texts.display_name ?? '',
  username: texts.username,
  bio: texts.bio ?? '',
  location: texts.location ?? '',
});

/** Name, username, bio and location. Opened from the Edit button on the own profile. */
export function EditProfileSheet({ visible, texts, onClose, onSaved }: EditProfileSheetProps) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(() => toDraft(texts));
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Every opening starts from what's on the profile, not from an edit that was dropped last time.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setDraft(toDraft(texts));
      setUsernameError(null);
    }
  }

  const isOpen = useRef(visible);
  useEffect(() => {
    isOpen.current = visible;
  }, [visible]);

  const change = (key: FieldKey, text: string) => {
    setDraft((previous) => ({ ...previous, [key]: text }));
    if (key === 'username') setUsernameError(null);
  };

  const save = async () => {
    const edited: ProfileTexts = {
      display_name: draft.display_name.trim() || null,
      username: draft.username.trim(),
      bio: draft.bio.trim() || null,
      location: draft.location.trim() || null,
    };
    if (!edited.username) {
      setUsernameError('You need a username.');
      return;
    }

    setSaving(true);
    const { success, error } = await updateProfile(edited);
    setSaving(false);

    if (success) {
      onSaved(edited);
      return;
    }
    const isTaken = error?.includes('profiles_username_key') ?? false;
    if (isTaken && isOpen.current) {
      setUsernameError(USERNAME_TAKEN);
    } else {
      // Also for a taken username when the sheet was dragged shut meanwhile, or nobody would hear about it.
      showError('Profile not saved', isTaken ? USERNAME_TAKEN : (blockedWordsMessage(error) ?? 'Check your internet and try again.'));
    }
  };

  return (
    <DragDismissSheet
      visible={visible}
      onClose={onClose}
      contentContainerStyle={[styles.content, { paddingBottom: Spacing.lg + insets.bottom }]}
      header={
        <View style={styles.header}>
          <ThemedText type="h3" accessibilityRole="header">Edit profile</ThemedText>
          <PillButton label="Save" tone="light" onPress={save} busy={saving} />
        </View>
      }>
      {FIELDS.map(({ key, label, input }) => (
        <View key={key} style={styles.field}>
          <ThemedText type="bodySmall" style={styles.label}>{label}</ThemedText>
          <Input
            {...input}
            value={draft[key]}
            onChangeText={(text) => change(key, text)}
            editable={!saving}
            accessibilityLabel={label}
          />
          {key === 'username' && usernameError && (
            <ThemedText type="bodySmall" style={styles.error} accessibilityLiveRegion="polite">
              {usernameError}
            </ThemedText>
          )}
        </View>
      ))}
    </DragDismissSheet>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingTop: Spacing.sm,
    gap: Spacing.md,
  },
  field: {
    gap: Spacing.xs,
  },
  label: {
    fontWeight: '600',
  },
  error: {
    color: AuroraColors.danger,
  },
});
