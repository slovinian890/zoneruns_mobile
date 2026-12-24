
import { ShowcaseCard } from '../showcase-card';
import { ShowcaseSheet, togglePin } from '../showcase-sheet';
import type { ProfileCard, ShowcaseItem } from '@/services/profileCardService';
import { setMyShowcase } from '@/services/profileLookService';
import type { MyHero, ShowcaseRef } from '@/services/supabase';
import { showError } from '@/services/toast';

jest.mock('@/services/toast', () => ({ showError: jest.fn(), showInfo: jest.fn(), showSuccess: jest.fn(), getToast: () => null, subscribeToToasts: () => () => {} }));
const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;

jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null, getAchievementIconName: () => 'star.fill' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/badge-icon', () => ({ BadgeIcon: () => null, tierForRunnerRank: () => 'gold' }));
jest.mock('@/components/hero-sprite', () => ({ HeroSprite: () => null }));
jest.mock('@/services/haptics', () => ({ selectionAsync: jest.fn() }));
jest.mock('@/services/profileLookService', () => ({ MAX_SHOWCASE_ITEMS: 4, setMyShowcase: jest.fn() }));
jest.mock('@/components/ui/drag-dismiss-sheet', () => ({
  DragDismissSheet: ({ visible, header, children }: { visible: boolean; header: unknown; children: unknown }) =>
    visible ? jest.requireActual('react').createElement('Sheet', null, header, children) : null,
}));

const badge = (id: string) => ({ id, title: `Badge ${id}`, icon: 'x', category: 'Distance', requirement_value: 1, description: '', earned_at: '' });
const oldRun: ShowcaseItem = { kind: 'run', id: 'r9', km: 7, date: '2026-11-01', seconds_per_km: null };
const card = {
  badges: ['b1', 'b2', 'b3', 'b4'].map(badge),
  bests: {
    longest_run: { run_id: 'r1', km: 14.2, date: '' },
    best_pace: { run_id: 'r1', seconds_per_km: 292, date: '' },
    most_tiles: { run_id: 'r2', tiles: 48, date: '' },
    longest_streak: 3,
  },
  showcase: [oldRun],
} as unknown as ProfileCard;
const heroes = [
  { hero_id: 'h1', slug: 'angel', name: 'Angel', rarity: 'common', owned: true, tier: 2 },
  { hero_id: 'h2', slug: 'cleric', name: 'Cleric', rarity: 'common', owned: false, tier: null },
] as MyHero[];

const mockSet = jest.mocked(setMyShowcase);
const onSaved = jest.fn();
let sheet: ReactTestRenderer;
const element = (visible: boolean, shown = card) => (
  <ShowcaseSheet visible={visible} card={shown} heroes={heroes} onClose={jest.fn()} onSaved={onSaved} />
);
const open = (shown = card) => act(async () => { sheet = create(element(true, shown)); });
const all = (label: string) => sheet.root.findAllByProps({ accessibilityLabel: label });
const press = (label: string) => act(async () => all(label)[0].props.onPress());

beforeEach(() => {
  jest.clearAllMocks();
  mockSet.mockResolvedValue([]);
});

describe('togglePin', () => {
  const pins: ShowcaseRef[] = ['a', 'b', 'c', 'd'].map((id) => ({ kind: 'badge', id }));
  it('takes a pin off and keeps the order of the rest', () => {
    expect(togglePin(pins, pins[1]).map(({ id }) => id)).toEqual(['a', 'c', 'd']);
  });
  it('takes no fifth one', () => {
    expect(togglePin(pins, { kind: 'hero', id: 'a' })).toBe(pins);
  });
});

describe('ShowcaseSheet', () => {
  it('shows a run that is best at two things once, and only owned heroes', async () => {
    await open();
    expect(all('Longest run, 14.2 km').length).toBeGreaterThan(0);
    expect(all('Fastest run, 4:52 /km')).toHaveLength(0);
    expect(all('Most tiles run, 48 tiles').length).toBeGreaterThan(0);
    expect(all('Cleric hero')).toHaveLength(0);
  });

  it('can take off a pinned run that is no longer a best', async () => {
    await open();
    await press('7 km run, number 1');
    await press('Angel hero');
    await press('Badge b2 badge');
    await press('Save');
    expect(mockSet).toHaveBeenCalledWith([{ kind: 'hero', id: 'h1' }, { kind: 'badge', id: 'b2' }]);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it('blocks the rest once four are pinned', async () => {
    await open();
    for (const id of ['b1', 'b2', 'b3']) await press(`Badge ${id} badge`);
    expect(all('Badge b4 badge')[0].props.accessibilityState.disabled).toBe(true);
    expect(all('Badge b1 badge, number 2')[0].props.accessibilityState).toEqual({ selected: true, disabled: false });
  });

  it('leaves out groups without anything', async () => {
    await open({ ...card, badges: [] });
    const texts = sheet.root.findAll((node: { props: { children?: unknown } }) => node.props.children === 'Badges');
    expect(texts).toHaveLength(0);
  });

  it('stays open with the picks when saving fails', async () => {
    mockSet.mockResolvedValue(null);
    await open();
    await press('Angel hero');
    await press('Save');
    expect(onSaved).not.toHaveBeenCalled();
    expect(showError).toHaveBeenCalled();
    expect(all('Angel hero, number 2').length).toBeGreaterThan(0);
  });

  it('forgets unsaved picks when it is opened again', async () => {
    await open();
    await press('Angel hero');
    await act(async () => sheet.update(element(false)));
    await act(async () => sheet.update(element(true)));
    expect(all('Angel hero, number 2')).toHaveLength(0);
  });
});

describe('ShowcaseCard', () => {
  const render = async (props: Parameters<typeof ShowcaseCard>[0]) => {
    let result!: ReactTestRenderer;
    await act(async () => { result = create(<ShowcaseCard {...props} />); });
    return result;
  };
  it('is not there for others when empty', async () => {
    expect((await render({ items: [] })).toJSON()).toBeNull();
  });
  it('fills up with empty places only for the owner', async () => {
    const places = (result: ReactTestRenderer) =>
      result.root.findAll((node: { type: unknown; props: { label?: string } }) => typeof node.type === 'function' && node.props.label === 'Add to showcase').length;
    expect(places(await render({ items: [oldRun], onEdit: jest.fn() }))).toBe(3);
    expect(places(await render({ items: [oldRun] }))).toBe(0);
  });
});
