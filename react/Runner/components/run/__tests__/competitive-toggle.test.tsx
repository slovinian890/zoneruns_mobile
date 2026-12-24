import { CompetitiveToggle } from '@/components/competitive-toggle';
import { getMyActiveGroup, getMyGroups } from '@/services/groupsService';
import { supabase, type Run } from '@/services/supabase';
import { showError } from '@/services/toast';

const { act, create } = jest.requireActual('react-test-renderer');

jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));
jest.mock('@/services/haptics', () => ({ selectionAsync: jest.fn() }));
jest.mock('@/services/groupsService', () => ({ getMyActiveGroup: jest.fn(), getMyGroups: jest.fn() }));
jest.mock('@/services/notificationsService', () => ({ getPlaceLabel: jest.fn(), notifyAttackVictims: jest.fn() }));
jest.mock('@/services/runsService', () => ({ localDateYmd: () => '2026-12-24' }));
jest.mock('@/services/authService', () => ({}));
jest.mock('@/services/supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));
jest.mock('@/services/toast', () => ({ showError: jest.fn(), showSuccess: jest.fn() }));

const run = { id: 'run', user_id: 'me', run_date: '2026-12-24', route_data: null, territory_claims: [], group_id: 'g1' } as unknown as Run;
const groups = [
  { id: 'g1', name: 'Morning', color: '#111111' },
  { id: 'g2', name: 'Evening', color: '#222222' },
];

const update = jest.fn();
/** What the server says to saving the team. */
const answer = (result: { data: unknown; error: { message: string } | null }) =>
  jest.mocked(supabase.from).mockReturnValue({
    update: update.mockReturnValue({ eq: () => ({ select: () => ({ maybeSingle: async () => result }) }) }),
  } as unknown as ReturnType<typeof supabase.from>);

const onTeamChanged = jest.fn();
const onCounted = jest.fn();
let screen: ReturnType<typeof create>;
const open = (changes: Partial<Run> = {}) =>
  act(async () => {
    screen = create(<CompetitiveToggle run={{ ...run, ...changes }} onCounted={onCounted} onTeamChanged={onTeamChanged} onOpenPaywall={jest.fn()} />);
  });
const find = (label: string) => screen.root.findAllByProps({ accessibilityLabel: label })[0];
const pick = (label: string) => act(async () => find(label).props.onPress());
const picked = () => ['Yourself', 'Morning', 'Evening'].filter((name) => find(name)?.props.accessibilityState.checked);
const text = () => JSON.stringify(screen.toJSON());

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(getMyGroups).mockResolvedValue({ success: true, groups } as Awaited<ReturnType<typeof getMyGroups>>);
  jest.mocked(getMyActiveGroup).mockResolvedValue({ group_id: 'g2', name: 'Evening', color: '#222222' });
  jest.mocked(supabase.rpc).mockReturnValue({
    single: async () => ({ data: { unlimited: false, daily_limit: 2, used: 0 }, error: null }),
  } as unknown as ReturnType<typeof supabase.rpc>);
  answer({ data: { group_id: 'x' }, error: null });
});

it('starts on the team the run was for, and can be moved to one other', async () => {
  await open();
  expect(picked()).toEqual(['Morning']);
  expect(text()).toContain('for you and Morning');
  await pick('Evening');
  expect(update).toHaveBeenCalledWith({ group_id: 'g2' });
  expect(picked()).toEqual(['Evening']);
  expect(text()).toContain('for you and Evening');
  expect(onTeamChanged).toHaveBeenCalledTimes(1);
});

it('can be just for yourself, also after the run was made competitive', async () => {
  await open({ territory_claims: [{ id: 'claim' }] });
  expect(text()).toContain('This run counts for you and Morning.');
  await pick('Yourself');
  expect(update).toHaveBeenCalledWith({ group_id: null });
  expect(picked()).toEqual(['Yourself']);
  expect(text()).toContain('This run counts.');
});

it('stays on the old team when saving fails, and says why', async () => {
  answer({ data: null, error: { message: 'run_group_too_old' } });
  await open();
  await pick('Evening');
  expect(picked()).toEqual(['Morning']);
  expect(showError).toHaveBeenCalledWith('That didn’t change', 'You can only change it for 24 hours after the run.');
  expect(onTeamChanged).not.toHaveBeenCalled();
});

it('can’t be made competitive while the team is being saved', async () => {
  let finish: (result: unknown) => void = () => {};
  jest.mocked(supabase.from).mockReturnValue({
    update: () => ({ eq: () => ({ select: () => ({ maybeSingle: () => new Promise((resolve) => { finish = resolve; }) }) }) }),
  } as unknown as ReturnType<typeof supabase.from>);
  await open();
  await act(async () => { find('Evening').props.onPress(); });
  expect(find('Competitive').props.disabled).toBe(true);
  await act(async () => finish({ data: { group_id: 'g2' }, error: null }));
  expect(find('Competitive').props.disabled).toBe(false);
});

it('counts as your own run after you left the group', async () => {
  await open({ group_id: 'gone' });
  expect(picked()).toEqual(['Yourself']);
});

describe('switching it off', () => {
  const claimed = { territory_claims: [{ id: 'claim' }] };
  const flip = () => act(async () => find('Competitive').props.onValueChange());
  /** What the server says to switching off. */
  const undoAnswer = (data: unknown) =>
    jest.mocked(supabase.rpc).mockImplementation(((name: string) =>
      name === 'undo_competitive_run'
        ? Promise.resolve({ data, error: null })
        : { single: async () => ({ data: { unlimited: false, daily_limit: 2, used: 0 }, error: null }) }) as never);

  it('gives the tiles back and can be switched on again', async () => {
    undoAnswer({ success: true });
    await open(claimed);
    expect(find('Competitive').props).toMatchObject({ value: true, disabled: false });
    await flip();
    expect(supabase.rpc).toHaveBeenCalledWith('undo_competitive_run', { p_run_id: 'run' });
    expect(find('Competitive').props).toMatchObject({ value: false, disabled: false });
    expect(onCounted).toHaveBeenCalledWith(null);
    expect(text()).toContain('2 of 2 left today');
    expect(text()).not.toContain('undone');
  });

  it('stays on when the tiles can’t be put back, and says why', async () => {
    undoAnswer({ success: false, reason: 'tiles_changed' });
    await open(claimed);
    await flip();
    expect(find('Competitive').props.value).toBe(true);
    expect(showError).toHaveBeenCalledWith('It’s still competitive', 'Some of its tiles have changed since, so they can’t be put back.');
    expect(onCounted).not.toHaveBeenCalled();
  });

  it('is locked, and says so beforehand, while the database can’t do it', async () => {
    await open({ ...claimed, group_id: undefined });
    expect(find('Competitive').props.disabled).toBe(true);
    await open({ group_id: undefined });
    expect(text()).toContain('Can’t be undone.');
  });
});

it('asks nothing without groups, or before the database knows teams', async () => {
  await open({ group_id: undefined });
  expect(find('Yourself')).toBeUndefined();
  expect(text()).toContain('for you and Evening');

  jest.mocked(getMyGroups).mockResolvedValue({ success: true, groups: [] });
  await open({ group_id: null });
  expect(find('Yourself')).toBeUndefined();
});
