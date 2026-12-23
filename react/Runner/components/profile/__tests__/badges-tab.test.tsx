import { getAllAchievements } from '@/services/statsService';
import type { Achievement, UserStats } from '@/services/supabase';

import { BadgesTab } from '../badges-tab';

// Comes with jest-expo, which doesn't bring its types along.
const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;

jest.mock('@/components/badge-icon', () => ({ BadgeIcon: () => null }));
jest.mock('@/components/profile/earned-badges', () => ({ EarnedBadges: () => null }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null, getAchievementIconName: () => 'star.fill' }));
// Signing in sets up a redirect address as it loads, which needs the app's manifest.
jest.mock('@/services/authService', () => ({ getCurrentUser: jest.fn() }));
// The progress maths stay real, only the list from the server is made up.
jest.mock('@/services/statsService', () => ({
  getAchievementProgress: jest.requireActual('@/services/statsService').getAchievementProgress,
  getAllAchievements: jest.fn(),
}));

const loadAchievements = jest.mocked(getAllAchievements);

const stats = {
  total_runs: 45,
  total_distance_km: 90,
  current_streak: 1,
  total_elevation_m: 300,
  total_calories: 0,
} as UserStats;

const achievement = (title: string, requirement_type: string, requirement_value: number): Achievement => ({
  id: title, title, description: 'About it', icon: 'x', category: 'x', requirement_type, requirement_value, created_at: '',
});

async function shownNext(achievements: Achievement[], earned: string[] = [], myStats: UserStats | null = stats) {
  loadAchievements.mockResolvedValue({ success: true, achievements });
  const badges = earned.map((id) => ({
    id, title: id, icon: 'x', category: 'x', requirement_value: 1, description: '', earned_at: '',
  }));
  const card = { badges, title: null };
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<BadgesTab card={card} stats={myStats} titles={[]} onOpenTitles={jest.fn()} onOpenAll={jest.fn()} />);
  });
  const labels: string[] = renderer.root
    .findAll((node: { type: unknown; props: { accessibilityLabel?: string } }) =>
      node.type === 'View' && node.props.accessibilityLabel?.includes('About it'))
    .map((node: { props: { accessibilityLabel: string } }) => node.props.accessibilityLabel);
  return labels.map((label) => label.split('.')[0]);
}

const RUNS_50 = achievement('50 runs', 'total_runs', 50); // 90%
const RUNS_100 = achievement('100 runs', 'total_runs', 100); // 45%
const KM_100 = achievement('100 km', 'total_distance', 100); // 90%
const KM_300 = achievement('300 km', 'total_distance', 300); // 30%
const STREAK_7 = achievement('7 days', 'streak_days', 7); // 14%
const CLIMB_500 = achievement('500 m up', 'total_elevation', 500); // 60%

it('shows the three closest, the closest first', async () => {
  expect(await shownNext([STREAK_7, RUNS_100, CLIMB_500, KM_100])).toEqual(['100 km', '500 m up', '100 runs']);
});

it('shows only the closest of each kind', async () => {
  expect(await shownNext([RUNS_100, RUNS_50, KM_300, STREAK_7])).toEqual(['50 runs', '300 km', '7 days']);
});

it('leaves out the earned ones, and moves on to the next of that kind', async () => {
  expect(await shownNext([RUNS_50, RUNS_100, CLIMB_500], ['50 runs'])).toEqual(['500 m up', '100 runs']);
});

it("leaves out what hasn't been started or can't be measured", async () => {
  const calories = achievement('Burner', 'total_calories', 500);
  const singleRun = achievement('Half marathon', 'single_run_distance', 21);
  expect(await shownNext([calories, singleRun])).toEqual([]);
});

it('shows nothing before the stats are there', async () => {
  expect(await shownNext([RUNS_50], [], null)).toEqual([]);
});
