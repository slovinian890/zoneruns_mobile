/**
 * What makes each hero move and glow like itself: a colour, a way of moving
 * and the particles around it. Purely visual, so adding a hero without an
 * entry here still works (it gets FALLBACK_TRAITS).
 */

export type ParticleStyle = 'ember' | 'holy' | 'snow' | 'leaf' | 'spore' | 'wisp' | 'tech' | 'heart' | 'bubble';

/** Distances are shares of the hero's own height, so they hold up at every tier. */
export interface HeroMotion {
  /** How far the chest and head rise with each breath. */
  breathe: number;
  /** How far the wing tips, tails and weapons travel up and down. */
  flap: number;
  /** Beats, in radians per second. */
  flapSpeed: number;
  /** How much the wings pull in on each beat, 0 to 1. */
  fold: number;
  /** Half-width of the body that stays rigid while everything outside it flaps. */
  core: number;
  /** Sideways lean of the head (or treetop) while the feet stay put. */
  sway: number;
  /** Jelly ripple running up the body. */
  wobble: number;
  /** Floats above the ground instead of standing on it. */
  hovers: boolean;
  /** How strongly it squashes and stretches on impact, 1 = normal. */
  bounce: number;
}

export interface HeroTraits {
  accent: string;
  /** Lighter partner of the accent, for sparks in front of the hero. */
  spark: string;
  particles: ParticleStyle;
  motion: HeroMotion;
}

const STANDING: HeroMotion = {
  breathe: 0.022, flap: 0.02, flapSpeed: 2.2, fold: 0, core: 0.24, sway: 0.008, wobble: 0, hovers: false, bounce: 1,
};
const WINGED: HeroMotion = { ...STANDING, flap: 0.085, flapSpeed: 3.4, fold: 0.1 };
const FLYING: HeroMotion = { ...WINGED, flap: 0.13, flapSpeed: 5, fold: 0.14, core: 0.2, hovers: true };
const GHOSTLY: HeroMotion = { ...WINGED, flap: 0.06, flapSpeed: 2, sway: 0.03, hovers: true };
const TAILED: HeroMotion = { ...STANDING, flap: 0.055, flapSpeed: 2.8, fold: 0.05, core: 0.2, sway: 0.014 };
const JELLY: HeroMotion = { ...STANDING, breathe: 0.05, flap: 0, wobble: 0.022, bounce: 1.7 };
const HEAVY: HeroMotion = { ...STANDING, breathe: 0.03, flap: 0.012, flapSpeed: 1.4, sway: 0, bounce: 0.55 };
const ROOTED: HeroMotion = { ...STANDING, breathe: 0.018, flap: 0.014, flapSpeed: 1.6, sway: 0.045, bounce: 0.8 };

const FALLBACK_TRAITS: HeroTraits = { accent: '#F2F2F4', spark: '#FFFFFF', particles: 'holy', motion: STANDING };

const HERO_TRAITS: Record<string, HeroTraits> = {
  angel: { accent: '#F2CE6B', spark: '#FFF6D8', particles: 'holy', motion: WINGED },
  paladin: { accent: '#F0B44A', spark: '#FFE9B0', particles: 'holy', motion: WINGED },
  cherub: { accent: '#FF6F96', spark: '#FFC2D2', particles: 'heart', motion: WINGED },
  'fallen-angel': { accent: '#9A7BFF', spark: '#D6C8FF', particles: 'wisp', motion: WINGED },
  cleric: { accent: '#4FD9B4', spark: '#CFFFF0', particles: 'holy', motion: WINGED },
  'frost-mage': { accent: '#6FC4FF', spark: '#E6F7FF', particles: 'snow', motion: WINGED },
  'sun-king': { accent: '#FFA63C', spark: '#FFE39A', particles: 'ember', motion: WINGED },
  'demon-king': { accent: '#FF5038', spark: '#FFB072', particles: 'ember', motion: STANDING },
  oracle: { accent: '#57B6FF', spark: '#D3EEFF', particles: 'bubble', motion: WINGED },
  'shadow-sovereign': { accent: '#3F9BFF', spark: '#A9E4FF', particles: 'wisp', motion: STANDING },
  enchantress: { accent: '#F284C4', spark: '#FFD3EC', particles: 'heart', motion: WINGED },
  'grim-reaper': { accent: '#5FEFA0', spark: '#D2FFE4', particles: 'wisp', motion: GHOSTLY },
  'guardian-teddy': { accent: '#F0B848', spark: '#FFEBB8', particles: 'holy', motion: STANDING },
  'feral-bear': { accent: '#E89A48', spark: '#FFDDA8', particles: 'leaf', motion: WINGED },
  'king-slime': { accent: '#74E058', spark: '#DBFFC8', particles: 'bubble', motion: JELLY },
  'rock-golem': { accent: '#6FBCFF', spark: '#D9F0FF', particles: 'spore', motion: HEAVY },
  kitsune: { accent: '#FF9442', spark: '#BDE6FF', particles: 'wisp', motion: TAILED },
  'fire-dragon': { accent: '#FF6A2A', spark: '#FFD05C', particles: 'ember', motion: WINGED },
  'lich-king': { accent: '#A66BFF', spark: '#E2CCFF', particles: 'wisp', motion: WINGED },
  'pirate-captain': { accent: '#3FD0B0', spark: '#C4FFF0', particles: 'bubble', motion: STANDING },
  mech: { accent: '#4FE0FF', spark: '#DDFAFF', particles: 'tech', motion: { ...HEAVY, flap: 0.03, flapSpeed: 6 } },
  'world-tree': { accent: '#62D873', spark: '#F6E27A', particles: 'leaf', motion: ROOTED },
  'mushroom-king': { accent: '#B06CFF', spark: '#EBD4FF', particles: 'spore', motion: { ...ROOTED, sway: 0.03 } },
  phoenix: { accent: '#FF8430', spark: '#FFDC70', particles: 'ember', motion: FLYING },
  'sir-whiskers': { accent: '#9DB8FF', spark: '#EEF3FF', particles: 'holy', motion: TAILED },
};

export function getHeroTraits(slug: string): HeroTraits {
  return HERO_TRAITS[slug] ?? FALLBACK_TRAITS;
}
