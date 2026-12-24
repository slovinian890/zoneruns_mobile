import type { ReactNode } from 'react';

import { updateWeeklyGoal } from '@/services/statsService';

import { GoalSheet } from '../goal-sheet';
import { showError } from '@/services/toast';

jest.mock('@/services/toast', () => ({ showError: jest.fn(), showInfo: jest.fn(), showSuccess: jest.fn(), getToast: () => null, subscribeToToasts: () => () => {} }));
// Comes with jest-expo, which doesn't bring its types along.
const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native-reanimated', () => ({ __esModule: true, default: { View: 'AnimatedView' } }));
jest.mock('@/components/ui/drag-dismiss-sheet', () => ({
  DragDismissSheet: ({ header, children }: { header: ReactNode; children: ReactNode }) => (
    <>
      {header}
      {children}
    </>
  ),
}));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));
jest.mock('@/components/themed-text', () => ({ ThemedText: 'ThemedText' }));
jest.mock('@/components/profile/pill-button', () => ({ PillButton: 'PillButton' }));
jest.mock('@/services/haptics', () => ({
  selectionAsync: jest.fn(),
  notificationAsync: jest.fn(),
  NotificationFeedbackType: { Success: 'success' },
}));
jest.mock('@/services/statsService', () => ({ updateWeeklyGoal: jest.fn() }));

const saveGoal = jest.mocked(updateWeeklyGoal);
const onClose = jest.fn();
const onSaved = jest.fn();

const sheet = (goalKm: number, visible = true) => (
  <GoalSheet visible={visible} goalKm={goalKm} onClose={onClose} onSaved={onSaved} />
);

async function open(goalKm: number): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(sheet(goalKm));
  });
  return renderer;
}

const byLabel = (renderer: ReactTestRenderer, label: string) =>
  renderer.root.findAll((node: { props: Record<string, unknown> }) => node.props.accessibilityLabel === label)[0];
const press = (renderer: ReactTestRenderer, label: string) =>
  act(async () => byLabel(renderer, label).props.onPress());
const save = (renderer: ReactTestRenderer) =>
  act(async () => renderer.root.findByType('PillButton').props.onPress());
const turnOffButtons = (renderer: ReactTestRenderer) =>
  renderer.root.findAll((node: { props: Record<string, unknown> }) => node.props.children === 'Turn the goal off');

beforeEach(() => {
  jest.clearAllMocks();
  saveGoal.mockResolvedValue({ success: true });
});

it('starts at 15 without a goal, and offers nothing to turn off', async () => {
  const renderer = await open(0);
  expect(byLabel(renderer, '15 kilometres a week')).toBeDefined();
  expect(turnOffButtons(renderer)).toHaveLength(0);
});

it('saves the changed goal and closes', async () => {
  const renderer = await open(25);
  await press(renderer, 'One kilometre more');
  await save(renderer);
  expect(saveGoal).toHaveBeenCalledWith(26);
  expect(onSaved).toHaveBeenCalledWith(26);
  expect(onClose).toHaveBeenCalled();
});

it('stays between 1 and 200', async () => {
  expect(byLabel(await open(1), 'One kilometre less').props.disabled).toBe(true);
  expect(byLabel(await open(200), 'One kilometre more').props.disabled).toBe(true);
});

it('stays open and says so when saving fails', async () => {
  saveGoal.mockResolvedValue({ success: false, error: 'offline' });
  const renderer = await open(25);
  await save(renderer);
  expect(showError).toHaveBeenCalled();
  expect(onSaved).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
});

it('turns the goal off', async () => {
  const renderer = await open(25);
  let button = turnOffButtons(renderer)[0];
  while (!button.props.onPress) button = button.parent;
  await act(async () => button.props.onPress());
  expect(saveGoal).toHaveBeenCalledWith(0);
  expect(onSaved).toHaveBeenCalledWith(0);
});

it('forgets an unsaved change when it opens again', async () => {
  const renderer = await open(25);
  await press(renderer, '40 kilometres');
  await act(async () => renderer.update(sheet(25, false)));
  await act(async () => renderer.update(sheet(25)));
  expect(byLabel(renderer, '25 kilometres a week')).toBeDefined();
});
