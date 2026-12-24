
import { updateProfile } from '@/services/profileService';

import { EditProfileSheet, type ProfileTexts } from '../edit-profile-sheet';
import { showError } from '@/services/toast';

jest.mock('@/services/toast', () => ({ showError: jest.fn(), showInfo: jest.fn(), showSuccess: jest.fn(), getToast: () => null, subscribeToToasts: () => () => {} }));
// Comes with jest-expo, which doesn't bring its types along.
const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/ui/drag-dismiss-sheet', () => ({
  DragDismissSheet: ({ visible, header, children }: { visible: boolean; header: unknown; children: unknown }) =>
    visible ? jest.requireActual('react').createElement('Sheet', null, header, children) : null,
}));
jest.mock('@/components/themed-text', () => ({ ThemedText: 'ThemedText' }));
jest.mock('@/components/ui/input', () => ({ Input: 'Input' }));
jest.mock('@/components/profile/pill-button', () => ({ PillButton: 'PillButton' }));
jest.mock('@/services/profileService', () => ({ updateProfile: jest.fn() }));

const saveProfile = jest.mocked(updateProfile);
const onClose = jest.fn();
const onSaved = jest.fn();

const texts: ProfileTexts = { display_name: 'Ana', username: 'ana', bio: null, location: 'Kranj' };

const sheet = (visible = true, shown = texts) => (
  <EditProfileSheet visible={visible} texts={shown} onClose={onClose} onSaved={onSaved} />
);

async function open(): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(sheet());
  });
  return renderer;
}

const field = (renderer: ReactTestRenderer, label: string) => renderer.root.findByProps({ accessibilityLabel: label });
const type = (renderer: ReactTestRenderer, label: string, text: string) =>
  act(async () => field(renderer, label).props.onChangeText(text));
const save = (renderer: ReactTestRenderer) =>
  act(async () => renderer.root.findByType('PillButton').props.onPress());
const says = (renderer: ReactTestRenderer, message: string) =>
  renderer.root.findAllByProps({ children: message }).length > 0;

beforeEach(() => {
  jest.clearAllMocks();
  saveProfile.mockResolvedValue({ success: true });
});

it('starts from the profile, with an empty field for a missing text', async () => {
  const renderer = await open();
  expect(field(renderer, 'Display name').props.value).toBe('Ana');
  expect(field(renderer, 'Bio').props.value).toBe('');
});

it('starts from the profile again on the next opening', async () => {
  const renderer = await open();
  await type(renderer, 'Bio', 'Dropped');
  await type(renderer, 'Username', '');
  await save(renderer);
  await act(async () => renderer.update(sheet(false)));
  await act(async () => renderer.update(sheet(true, { ...texts, location: 'Bled' })));

  expect(field(renderer, 'Bio').props.value).toBe('');
  expect(field(renderer, 'Username').props.value).toBe('ana');
  expect(field(renderer, 'Location').props.value).toBe('Bled');
  expect(says(renderer, 'You need a username.')).toBe(false);
});

it('keeps what is typed when the profile reloads behind it', async () => {
  const renderer = await open();
  await type(renderer, 'Bio', 'Typing');
  await act(async () => renderer.update(sheet(true, { ...texts })));
  expect(field(renderer, 'Bio').props.value).toBe('Typing');
});

it('trims the texts, saves empty ones as null and passes on what was saved', async () => {
  const renderer = await open();
  await type(renderer, 'Display name', '   ');
  await type(renderer, 'Username', ' ana2 ');
  await type(renderer, 'Bio', ' Early runs ');
  await type(renderer, 'Location', '');
  await save(renderer);

  const saved = { display_name: null, username: 'ana2', bio: 'Early runs', location: null };
  expect(saveProfile).toHaveBeenCalledWith(saved);
  expect(onSaved).toHaveBeenCalledWith(saved);
});

it('refuses an empty username without a request', async () => {
  const renderer = await open();
  await type(renderer, 'Username', '  ');
  await save(renderer);
  expect(says(renderer, 'You need a username.')).toBe(true);
  expect(saveProfile).not.toHaveBeenCalled();
});

it('says under the field that a username is taken, until it changes', async () => {
  saveProfile.mockResolvedValue({
    success: false,
    error: 'duplicate key value violates unique constraint "profiles_username_key"',
  });
  const renderer = await open();
  await save(renderer);
  expect(says(renderer, 'Someone already has this username.')).toBe(true);
  expect(showError).not.toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();

  await type(renderer, 'Username', 'ana3');
  expect(says(renderer, 'Someone already has this username.')).toBe(false);
});

it('still tells that a username is taken when the sheet was closed meanwhile', async () => {
  let answer!: (result: Awaited<ReturnType<typeof updateProfile>>) => void;
  saveProfile.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const renderer = await open();
  // Not waited for: the answer only comes once the sheet is closed.
  await act(async () => void renderer.root.findByType('PillButton').props.onPress());
  await act(async () => renderer.update(sheet(false)));
  await act(async () => answer({ success: false, error: 'duplicate key value violates "profiles_username_key"' }));
  expect(showError).toHaveBeenCalledWith('Profile not saved', 'Someone already has this username.');
});

it('stays open with the typed texts when saving fails', async () => {
  saveProfile.mockResolvedValue({ success: false, error: 'Network request failed' });
  const renderer = await open();
  await type(renderer, 'Bio', 'Early runs');
  await save(renderer);
  expect(showError).toHaveBeenCalledTimes(1);
  expect(onSaved).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  expect(field(renderer, 'Bio').props.value).toBe('Early runs');
  expect(renderer.root.findByType('PillButton').props.busy).toBe(false);
});

it('says so when a text has a blocked word', async () => {
  const answer = 'Some of those words aren’t allowed here. Try other ones.';
  saveProfile.mockResolvedValue({ success: false, error: answer });
  await save(await open());
  expect(showError).toHaveBeenCalledWith('Profile not saved', answer);
});
