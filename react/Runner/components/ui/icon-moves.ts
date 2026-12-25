/**
 * How each icon moves when it's tapped. The moves follow the animated icons on
 * animate-ui.com, which only run in a browser, so they are rebuilt here.
 *
 * Every list is a row of keyframes, evenly spread over the duration. x and y are
 * in units of a 24-wide icon, so a small icon moves less than a big one.
 *
 * A move must end looking the way it began: at rest, or turned by an angle the
 * icon looks the same at (90 degrees for a plus, 60 for a hexagon).
 */
export interface IconMove {
  duration: number;
  /** The point it turns and grows around. The middle when left out. */
  origin?: string;
  x?: number[];
  y?: number[];
  rotate?: number[];
  scale?: number[];
  scaleX?: number[];
  scaleY?: number[];
}

const POP: IconMove = { duration: 450, scale: [1, 0.82, 1.12, 1] };
const BEAT: IconMove = { duration: 550, scale: [1, 0.85, 1.25, 1] };
const WIGGLE: IconMove = { duration: 550, rotate: [0, -12, 12, -6, 0] };
const HOP: IconMove = { duration: 500, y: [0, -4, 0, -1, 0] };
const CHEER: IconMove = { duration: 650, rotate: [0, -10, 10, -5, 0], y: [0, -3, 0, -1, 0] };
const QUARTER_TURN: IconMove = { duration: 400, rotate: [0, 90] };
const BLINK: IconMove = { duration: 380, scaleY: [1, 0.15, 1] };
const SHAKE: IconMove = { duration: 450, x: [0, -3, 3, -2, 2, 0] };
const TALK: IconMove = { duration: 500, origin: 'bottom left', scale: [1, 0.85, 1.12, 1], rotate: [0, -8, 4, 0] };
const LOCK: IconMove = { duration: 600, rotate: [0, -10, 12, 0], scale: [1, 0.88, 1, 1] };
const TURN_PAGE: IconMove = { duration: 500, rotate: [0, -7, 5, 0], y: [0, -2, 0, 0] };
const TIP: IconMove = { duration: 600, origin: 'bottom center', rotate: [0, 14, -9, 4, 0] };
const TRASH: IconMove = { duration: 500, origin: 'bottom center', rotate: [0, -10, 10, -5, 0], y: [0, -2, 0, -1, 0] };
const HEXAGON: IconMove = { duration: 500, rotate: [0, 60], scale: [1, 0.85, 1] };

const slide = (axis: 'x' | 'y', distance: number): IconMove => ({ duration: 420, [axis]: [0, distance, 0] });

const MOVES: Record<string, IconMove> = {
  // Navigation & UI
  'house.fill': HOP,
  'person.fill': { duration: 500, y: [0, 3, -3, 0] },
  'person.2.fill': { duration: 500, y: [0, 3, -3, 0] },
  'gearshape.fill': { duration: 800, rotate: [0, 90, 180] },
  'chevron.left': slide('x', -5),
  'chevron.right': slide('x', 5),
  'chevron.down': slide('y', 5),
  'chevron.up': slide('y', -5),
  xmark: QUARTER_TURN,
  plus: QUARTER_TURN,
  minus: { duration: 380, scaleX: [1, 0.5, 1] },
  ellipsis: { duration: 450, scaleX: [1, 1.3, 0.9, 1] },
  'flag.fill': { duration: 700, origin: 'bottom left', rotate: [0, 12, -8, 4, 0] },
  magnifyingglass: { duration: 700, origin: 'bottom right', rotate: [0, 17, -10, 5, -1, 0] },
  link: WIGGLE,
  paperplane: { duration: 600, x: [0, -2, 6, 0], y: [0, 2, -6, 0], scale: [1, 0.85, 1.05, 1] },
  'paperplane.fill': { duration: 600, x: [0, -2, 6, 0], y: [0, 2, -6, 0], scale: [1, 0.85, 1.05, 1] },
  'arrow.up.circle.fill': slide('y', -4),
  'arrow.up.right': slide('y', -4),
  'square.and.arrow.up': { duration: 500, x: [0, -1, 4, 0], y: [0, 1, -3, 0] },
  'arrow.right.square.fill': slide('x', 4),
  'music.note': WIGGLE,
  pencil: { duration: 550, origin: 'bottom left', rotate: [0, -12, 8, -5, 0] },
  'paintbrush.fill': { duration: 600, origin: 'top right', rotate: [0, -12, 12, 0] },
  calendar: HOP,

  // Running
  'figure.run': { duration: 550, x: [0, -2, 5, 0], rotate: [0, -4, 10, 0] },
  'flame.fill': { duration: 700, origin: 'bottom center', scaleY: [1, 1.15, 0.9, 1.07, 1], rotate: [0, 5, -5, 2, 0] },
  stopwatch: WIGGLE,
  applewatch: WIGGLE,
  'clock.fill': WIGGLE,
  'chart.line.uptrend.xyaxis': { duration: 500, origin: 'bottom left', scaleY: [1, 0.6, 1.1, 1] },
  'bolt.fill': { duration: 450, scale: [1, 0.8, 1.2, 1], rotate: [0, -8, 6, 0] },
  'mountain.2.fill': { duration: 500, origin: 'bottom center', scaleY: [1, 0.75, 1.1, 1] },

  // Feed & media
  heart: BEAT,
  'heart.fill': BEAT,
  'star.fill': { duration: 600, scale: [1, 0.85, 1.25, 1], rotate: [0, -12, 12, 0] },
  sparkles: BEAT,
  'bubble.left': TALK,
  'bubble.left.fill': TALK,
  'newspaper.fill': TURN_PAGE,
  'doc.text.fill': TURN_PAGE,
  'play.fill': slide('x', 4),
  'pause.fill': { duration: 420, scaleX: [1, 0.7, 1] },
  'camera.fill': { duration: 450, scale: [1, 0.8, 1.08, 1] },
  trash: TRASH,
  'trash.fill': TRASH,
  'ghost.fill': { duration: 900, y: [0, -4, 0, -2, 0], rotate: [0, 7, -7, 3, 0] },

  // Sign-in & safety
  'envelope.fill': HOP,
  'lock.fill': LOCK,
  'key.fill': { duration: 550, rotate: [0, 25, -10, 0] },
  'eye.fill': BLINK,
  'eye.slash.fill': BLINK,
  'exclamationmark.triangle.fill': SHAKE,

  // Rewards & store
  'trophy.fill': CHEER,
  'medal.fill': { duration: 650, origin: 'top center', rotate: [0, 14, -10, 5, 0] },
  'crown.fill': CHEER,
  'coins.fill': HOP,
  'bag.fill': { duration: 600, origin: 'top center', rotate: [0, 12, -9, 4, 0] },
  'arrow.clockwise': { duration: 700, rotate: [0, 360] },
  'bounty.fill': { duration: 500, rotate: [0, 90], scale: [1, 0.8, 1] },

  // Map
  'location.fill': {
    duration: 750,
    origin: 'bottom center',
    scale: [1, 0.8, 1, 1],
    rotate: [0, 22, -6, 0],
    y: [0, -4, 0, 0],
  },
  'location.north.fill': { duration: 600, rotate: [0, 30, -12, 0] },
  'map.fill': TIP,
  hexagon: HEXAGON,
  'hexagon.fill': HEXAGON,
  'square.3.layers.3d': { duration: 500, scaleY: [1, 0.7, 1.15, 1] },

  // Lists & settings
  'list.bullet': slide('x', 3),
  'list.bullet.rectangle': slide('x', 3),
  'questionmark.circle.fill': WIGGLE,
  'bell.fill': { duration: 850, origin: 'top center', rotate: [0, 20, -14, 10, -6, 3, 0] },
  'sun.max.fill': { duration: 700, rotate: [0, 180] },
  'iphone.radiowaves.left.and.right': SHAKE,
};

/** An icon with no move of its own still answers a tap with a small pop. */
export function getIconMove(name: string): IconMove {
  return MOVES[name] ?? POP;
}
