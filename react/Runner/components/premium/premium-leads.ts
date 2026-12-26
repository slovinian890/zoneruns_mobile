import type { IconSymbolName } from '@/components/ui/icon-symbol';
import type { PremiumLead } from '@/services/premiumRequest';
import { TILE_DAYS } from '@/services/tileClocks';
import { TILE_PRICE_FROM } from '@/services/tileShop';

interface PremiumPerk {
  /** The lead that already shows it, or 'badge', which no lock is about. */
  key: PremiumLead | 'badge';
  icon: IconSymbolName;
  name: string;
}

/** Everything in Premium, as short as possible. */
const PERKS: PremiumPerk[] = [
  { key: 'competitive', icon: 'trophy.fill', name: 'Unlimited runs' },
  { key: 'ghost', icon: 'ghost.fill', name: 'Ghost runs' },
  { key: 'live', icon: 'figure.run', name: 'Watch runs live' },
  { key: 'heat', icon: 'flame.fill', name: 'Hot zones' },
  { key: 'badge', icon: 'checkmark.seal.fill', name: 'Certified' },
  { key: 'frames', icon: 'sparkles', name: 'Photo frames' },
  { key: 'skins', icon: 'hexagon.fill', name: 'Tile skins' },
  { key: 'groups', icon: 'person.2.fill', name: 'Groups of 40' },
  { key: 'clock', icon: 'clock.fill', name: 'Tiles last longer' },
  { key: 'tiles', icon: 'coins.fill', name: 'Buy free tiles' },
  // An iPhone only feature, and so is buying Premium.
  { key: 'lockscreen', icon: 'map.fill', name: 'Lock screen map' },
];

/** What else comes with Premium, next to what was tapped. The popup shows tile skins when nothing was. */
export const otherPerks = (lead: PremiumLead = 'skins') => PERKS.filter(({ key }) => key !== lead);

interface LeadWords {
  title: string;
  text: string;
  /** What they can do without paying, when a limit is what stopped them. */
  freeWay?: string;
  /** Said once they have Premium. */
  unlocked: { title: string; text?: string };
}

const WELCOME = { title: 'Welcome to Premium' };

/** What the popup says about the thing that was tapped. */
export function leadWords(lead?: PremiumLead, pick?: string, coins?: number): LeadWords {
  switch (lead) {
    case 'heat':
      return {
        title: 'See where the fights are',
        text: 'Hotter tiles changed hands more often.',
        unlocked: { title: 'Hot zones are on', text: 'Welcome to Premium.' },
      };
    case 'live':
      return {
        title: 'Watch runs as they happen',
        text: 'See who is running now, and their tiles fill in one after another.',
        unlocked: { title: 'You can now watch live runs', text: 'Welcome to Premium.' },
      };
    case 'skins':
      return { title: `Your land, in ${pick ?? 'gold'}`, text: 'Everyone sees your tiles like this.', unlocked: WELCOME };
    case 'frames':
      return {
        title: 'A frame that never stands still',
        text: coins ? `Four frames are included. This one also costs ${coins} coins.` : 'Four frames are included, on your own photo.',
        unlocked: WELCOME,
      };
    case 'banner':
      return { title: 'A banner only members have', text: 'It goes behind your tiles on your profile.', unlocked: WELCOME };
    case 'ghost':
      return {
        title: 'Stay a ghost all day',
        text: 'You used today’s ghost run. With Premium there is no limit.',
        freeWay: 'Run without it',
        unlocked: { title: 'Ghost run is on', text: 'Welcome to Premium.' },
      };
    case 'competitive':
      return {
        title: 'Both competitive runs are used',
        text: 'With Premium there is no limit.',
        // A run from yesterday counts towards yesterday, so there is nothing to wait for.
        freeWay: pick === 'today' ? 'Wait for 2 new ones at 00:00' : undefined,
        // Not switched on for them: it can't be undone.
        unlocked: { title: 'No more daily limit', text: 'You can now make this run competitive.' },
      };
    case 'groups':
      return {
        title: 'Room for 40 runners',
        text: 'Twice as many as now, in every group you make.',
        freeWay: 'Make it for 20',
        unlocked: { title: 'Your group gets 40 places', text: 'Welcome to Premium.' },
      };
    case 'clock':
      return {
        title: 'Twice the time for every tile',
        text: `Your tiles keep their level for ${TILE_DAYS.premium} days without a run, not ${TILE_DAYS.free}.`,
        unlocked: { title: `Your tiles now have ${TILE_DAYS.premium} days`, text: 'Welcome to Premium.' },
      };
    case 'tiles':
      return {
        title: 'Take land anywhere',
        text: `Buy up to 30 free tiles a day with your coins, from ${TILE_PRICE_FROM} each.`,
        unlocked: { title: 'You can now buy tiles', text: 'Welcome to Premium.' },
      };
    case 'lockscreen':
      return {
        title: 'Your run on a map, without unlocking',
        text: 'Streets, your route and your tiles on the lock screen, live during every run.',
        unlocked: { title: 'The map is on your lock screen', text: 'Start a run to see it.' },
      };
    default:
      return { title: 'Do more with Premium', text: 'Your tiles in gold, and all of this:', unlocked: WELCOME };
  }
}
