import type { TourTargetId } from '@/components/tour/tour-targets';
import type { IconSymbolName } from '@/components/ui/icon-symbol';
import { LOOP_CLOSE_THRESHOLD_M } from '@/services/territoryService';
import { TILE_DAYS } from '@/services/tileClocks';

export type TourTab = 'index' | 'map' | 'feed' | 'friends' | 'profile';

export const TOUR_TABS: Record<TourTab, { name: string; href: '/(tabs)' | `/(tabs)/${Exclude<TourTab, 'index'>}` }> = {
  index: { name: 'Run', href: '/(tabs)' },
  map: { name: 'Map', href: '/(tabs)/map' },
  feed: { name: 'Feed', href: '/(tabs)/feed' },
  friends: { name: 'Social', href: '/(tabs)/friends' },
  profile: { name: 'Profile', href: '/(tabs)/profile' },
};

export interface TourStep {
  tab: TourTab;
  /** Without one, or while it isn't on the screen, the text stands in the middle. */
  target?: TourTargetId;
  icon: IconSymbolName;
  title: string;
  /** What it does, and why it's there. */
  text: string;
}

export const TOUR_STEPS: TourStep[] = [
  {
    tab: 'index',
    target: 'run-start',
    icon: 'play.fill',
    title: 'Start run',
    text: `Records your route, time and pace. Finish within ${LOOP_CLOSE_THRESHOLD_M} m of your start to close a loop. To stop, hold the stop button, so a stray tap can’t end your run.`,
  },
  {
    tab: 'index',
    target: 'run-team',
    icon: 'flag.fill',
    title: 'Who you run for',
    text: 'Run for yourself, or pick a group so your tiles count for all of you.',
  },
  {
    tab: 'index',
    target: 'run-ghost',
    icon: 'ghost.fill',
    title: 'Ghost run',
    text: 'Take tiles in secret: rivals get no alert. You have one a day, or as many as you like with Premium.',
  },
  {
    tab: 'index',
    target: 'run-week',
    icon: 'flame.fill',
    title: 'Your week',
    text: 'How far you ran this week. Tap it to open your profile, where you set a weekly goal.',
  },
  {
    tab: 'index',
    target: 'run-coins',
    icon: 'coins.fill',
    title: 'Coins',
    text: 'You earn them by running and by opening the app each day. Tap to spend them in the store.',
  },
  {
    tab: 'index',
    target: 'run-locate',
    icon: 'location.north.fill',
    title: 'Back to you',
    text: 'Moved the map? This brings it back to where you are.',
  },
  {
    tab: 'map',
    target: 'map-switch',
    icon: 'hexagon.fill',
    title: 'Whose tiles',
    text: 'See everyone’s tiles, or only those that groups hold. Tap any tile to see its owner. You can make your own stronger, or put a bounty on a rival’s.',
  },
  {
    tab: 'map',
    target: 'map-clock',
    icon: 'clock.fill',
    title: 'Days left',
    text: `Tiles nobody runs over fade after ${TILE_DAYS.free} days, or ${TILE_DAYS.premium} with Premium. The clock shows which ones need a visit first.`,
  },
  {
    tab: 'map',
    target: 'map-layers',
    icon: 'square.3.layers.3d',
    title: 'More on the map',
    text: 'With Premium, see who is running now and where tiles changed hands today. Select tiles puts a bounty on several at once.',
  },
  {
    tab: 'map',
    target: 'map-locate',
    icon: 'location.north.fill',
    title: 'Where you are',
    text: 'Look around the whole city, then come back here with one tap.',
  },
  {
    tab: 'feed',
    target: 'feed-post',
    icon: 'plus',
    title: 'New post',
    text: 'The feed is where runners share their runs. Tap plus to write a post of your own.',
  },
  {
    tab: 'friends',
    target: 'social-search',
    icon: 'magnifyingglass',
    title: 'Find runners',
    text: 'Search for a friend by username and follow them. Your groups and your runs are on this page too.',
  },
  {
    tab: 'friends',
    target: 'social-messages',
    icon: 'paperplane.fill',
    title: 'Messages',
    text: 'Write to another runner to plan a run, or to warn them about their tiles.',
  },
  {
    tab: 'profile',
    target: 'profile-shortcuts',
    icon: 'star.fill',
    title: 'Your four shortcuts',
    text: 'Heroes to unlock, your group, the rankings and the store.',
  },
  {
    tab: 'profile',
    target: 'profile-customize',
    icon: 'paintbrush.fill',
    title: 'Your look',
    text: 'Change how your profile and your tiles look to everyone else.',
  },
  {
    tab: 'profile',
    target: 'profile-share',
    icon: 'square.and.arrow.up',
    title: 'Share your profile',
    text: 'Makes a card of your profile to send to friends.',
  },
  {
    tab: 'profile',
    target: 'profile-settings',
    icon: 'gearshape.fill',
    title: 'Settings',
    text: 'Notifications, privacy and your account. This tour is there too, under Help.',
  },
  {
    tab: 'index',
    icon: 'figure.run',
    title: 'Your turn',
    text: 'Run a loop, then switch on Competitive to take your first tiles. If your phone asks about notifications, allow them to hear when a rival takes one.',
  },
];
