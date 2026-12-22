/**
 * Turns the raw hero art into the sprites the app actually shows.
 *
 *   node scripts/build-hero-sprites.js      (from react/Runner)
 *
 * In:  assets/images/heroes/<slug>/tier-NN.png      (160x160, straight off the sheet)
 * Out: assets/images/heroes-cut/<slug>/tier-NN.png  (character only, transparent)
 *      constants/hero-sprites.ts                    (manifest, incl. each frame's size)
 *
 * The raw art has its scenery painted in: a dark backdrop, a ground shadow, an
 * aura disc from tier 10 and light rays from tier 13. The app draws all of
 * those live (components/heroes/hero-stage.tsx), so here they come off, along
 * with the loose sparkles. What's left is cropped to the character and blown up
 * by a whole number, so plain <Image>s stay crisp instead of going blurry.
 *
 * Uses pngjs, which Expo's own tooling already installs.
 */
const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

const ROOT = process.cwd();
const SOURCE = path.join(ROOT, 'assets/images/heroes');
const OUTPUT = path.join(ROOT, 'assets/images/heroes-cut');
const MANIFEST = path.join(ROOT, 'constants/hero-sprites.ts');

const SIZE = 160;
const TIERS = 15;
const AURA_FROM_TIER = 10;
const RAYS_FROM_TIER = 13;
const BACKDROP = 0x13111c;
const SHADOW_STRENGTH = 0.35;
const SHADOW_FROM_ROW = 134;
/** Longest side of a finished sprite is at least this many pixels. */
const MIN_OUTPUT_SIDE = 360;

const HEROES = [
  ['angel', 'Angel', 'common'],
  ['paladin', 'Paladin', 'common'],
  ['cherub', 'Cherub', 'common'],
  ['fallen-angel', 'Fallen Angel', 'rare'],
  ['cleric', 'Cleric', 'common'],
  ['frost-mage', 'Frost Mage', 'rare'],
  ['sun-king', 'Sun King', 'epic'],
  ['demon-king', 'Demon King', 'epic'],
  ['oracle', 'Oracle', 'rare'],
  ['shadow-sovereign', 'Shadow Sovereign', 'epic'],
  ['enchantress', 'Enchantress', 'rare'],
  ['grim-reaper', 'Grim Reaper', 'epic'],
  ['guardian-teddy', 'Guardian Teddy', 'common'],
  ['feral-bear', 'Feral Bear', 'rare'],
  ['king-slime', 'King Slime', 'common'],
  ['rock-golem', 'Rock Golem', 'rare'],
  ['kitsune', 'Kitsune', 'epic'],
  ['fire-dragon', 'Fire Dragon', 'legendary'],
  ['lich-king', 'Lich King', 'epic'],
  ['pirate-captain', 'Pirate Captain', 'rare'],
  ['mech', 'Mech', 'epic'],
  ['world-tree', 'World Tree', 'rare'],
  ['mushroom-king', 'Mushroom King', 'common'],
  ['phoenix', 'Phoenix', 'legendary'],
  ['sir-whiskers', 'Sir Whiskers', 'rare'],
];

/** Heroes whose young tiers were drawn with the head hovering over the body. */
const FLOATING_HEADS = new Set(['sir-whiskers', 'fire-dragon']);

const tierFile = (tier) => `tier-${String(tier).padStart(2, '0')}.png`;
const channels = (color) => [(color >> 16) & 255, (color >> 8) & 255, color & 255];
const brightness = (color) => Math.max(...channels(color));
const isNear = (a, b, tolerance) => channels(a).every((v, i) => Math.abs(v - channels(b)[i]) <= tolerance);
const darken = (color, amount) => channels(color).reduce((out, v) => (out << 8) | Math.round(v * (1 - amount)), 0);

function readPixels(slug, tier) {
  const png = PNG.sync.read(fs.readFileSync(path.join(SOURCE, slug, tierFile(tier))));
  if (png.width !== SIZE || png.height !== SIZE) throw new Error(`${slug} tier ${tier} is not ${SIZE}x${SIZE}`);
  const pixels = new Int32Array(SIZE * SIZE);
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = (png.data[i * 4] << 16) | (png.data[i * 4 + 1] << 8) | png.data[i * 4 + 2];
  }
  return pixels;
}

function countColors(pixels) {
  const counts = new Map();
  for (const color of pixels) counts.set(color, (counts.get(color) || 0) + 1);
  return counts;
}

/** The aura and the rays are each one flat colour, the same on every tier that has them. */
function findSceneryColors(slug) {
  const mostCommonDark = (counts, accept) =>
    [...counts].filter(([c, n]) => c !== BACKDROP && brightness(c) <= 0x3c && accept(c, n)).sort((a, b) => b[1] - a[1])[0][0];
  const beforeRays = countColors(readPixels(slug, RAYS_FROM_TIER - 1));
  const aura = mostCommonDark(countColors(readPixels(slug, AURA_FROM_TIER)), () => true);
  const rays = mostCommonDark(countColors(readPixels(slug, RAYS_FROM_TIER)), (c) => c !== aura && !beforeRays.has(c));
  return { aura, rays };
}

/** The aura is laid on twice in places, giving a second, stronger step of the same tint. */
function isStrongerAura(color, aura) {
  const tint = channels(aura).map((v, i) => v - channels(BACKDROP)[i]);
  const other = channels(color).map((v, i) => v - channels(BACKDROP)[i]);
  const ratio = other.reduce((sum, v, i) => sum + v * tint[i], 0) / tint.reduce((sum, v) => sum + v * v, 0);
  return ratio > 1.15 && ratio < 1.8 && other.every((v, i) => Math.abs(v - ratio * tint[i]) <= 1.6);
}

function findParts(isSolid) {
  const seen = new Uint8Array(SIZE * SIZE);
  const parts = [];
  for (let start = 0; start < seen.length; start++) {
    if (!isSolid[start] || seen[start]) continue;
    const part = [];
    const queue = [start];
    seen[start] = 1;
    while (queue.length) {
      const i = queue.pop();
      part.push(i);
      const x = i % SIZE;
      const y = (i / SIZE) | 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          const next = ny * SIZE + nx;
          if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE || !isSolid[next] || seen[next]) continue;
          seen[next] = 1;
          queue.push(next);
        }
      }
    }
    parts.push(part);
  }
  return parts.sort((a, b) => b.length - a.length);
}

const rowsOf = (part) => part.map((i) => (i / SIZE) | 0);
const topOf = (part) => Math.min(...rowsOf(part));
const bottomOf = (part) => Math.max(...rowsOf(part));

/** Loose sparkles are small and have none of the dark outline every real body part has. */
function isSparkle(part, pixels) {
  const outlined = part.filter((i) => brightness(pixels[i]) < 0x50).length;
  return part.length < 100 && outlined < part.length * 0.1;
}

function cutOut(slug, tier, scenery) {
  const pixels = readPixels(slug, tier);
  const background = new Set([BACKDROP]);
  if (tier >= AURA_FROM_TIER) {
    background.add(scenery.aura);
    for (const [color, count] of countColors(pixels)) {
      if (count >= 30 && isStrongerAura(color, scenery.aura)) background.add(color);
    }
  }
  if (tier >= RAYS_FROM_TIER) background.add(scenery.rays);
  const shadows = [...background].map((color) => darken(color, SHADOW_STRENGTH));

  const isSolid = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < pixels.length; i++) {
    const isShadow = i >= SHADOW_FROM_ROW * SIZE && shadows.some((color) => isNear(color, pixels[i], 1));
    isSolid[i] = background.has(pixels[i]) || isShadow ? 0 : 1;
  }

  const [body, ...rest] = findParts(isSolid);
  const isChickFoot = (part) => slug === 'phoenix' && tier < AURA_FROM_TIER && topOf(part) > bottomOf(body);
  const kept = [body, ...rest.filter((part) => isChickFoot(part) || !isSparkle(part, pixels))];

  // Drop a hovering head (and whatever sits on it) until it rests on the body.
  const drop = new Map(kept.map((part) => [part, 0]));
  if (FLOATING_HEADS.has(slug)) {
    const large = kept.filter((part) => part.length > 300).sort((a, b) => topOf(a) - topOf(b));
    const [head, torso] = large;
    const gap = torso ? topOf(torso) - bottomOf(head) : 0;
    if (gap > 1) for (const part of kept) if (part !== torso) drop.set(part, gap + 2);
  }

  // Bodies first, heads over them.
  const canvas = new Map();
  for (const part of [...kept].sort((a, b) => drop.get(a) - drop.get(b))) {
    for (const i of part) canvas.set(i + drop.get(part) * SIZE, pixels[i]);
  }

  // Once it has wings, the dragon's head is only held up by them, so give it a neck.
  if (slug === 'fire-dragon') addNeck(canvas);

  // The chick was drawn with feet but no legs.
  for (const foot of kept.filter(isChickFoot)) {
    const brightest = foot.reduce((best, i) => (brightness(pixels[i]) > brightness(pixels[best]) ? i : best));
    const x = brightest % SIZE;
    for (let y = bottomOf(body); y < topOf(foot) + 1; y++) canvas.set(y * SIZE + x, pixels[brightest]);
  }
  return canvas;
}

const NECK_HALF_WIDTH = 7;
const NECK_MAX_GAP = 14;

/** The purest red across one row of the chest: skin, not the belly plates or a shaded fold. */
function reddestIn(canvas, y, middle) {
  let best = 0;
  let bestRedness = -Infinity;
  for (let x = middle - NECK_HALF_WIDTH * 2; x < middle + NECK_HALF_WIDTH * 2; x++) {
    const color = canvas.get(y * SIZE + x);
    if (color === undefined) continue;
    const [r, g] = channels(color);
    if (r - g > bestRedness) [best, bestRedness] = [color, r - g];
  }
  return best;
}

/** Fills the gap between chin and shoulders with skin, edged like the rest of the art. */
function addNeck(canvas) {
  const middle = SIZE / 2;
  for (let x = middle - NECK_HALF_WIDTH; x < middle + NECK_HALF_WIDTH; x++) {
    let chin = null;
    for (let y = 1; y < SIZE; y++) {
      const isEmpty = !canvas.has(y * SIZE + x);
      if (isEmpty && canvas.has((y - 1) * SIZE + x)) chin = y - 1;
      if (isEmpty || chin === null) continue;
      const gap = y - chin - 1;
      if (gap > 0 && gap <= NECK_MAX_GAP && y < SHADOW_FROM_ROW - 10) {
        const isEdge = x === middle - NECK_HALF_WIDTH || x === middle + NECK_HALF_WIDTH - 1;
        const outline = canvas.get(chin * SIZE + x);
        const skin = reddestIn(canvas, y + 4, middle);
        // The outlines above and below the gap become skin too, so it reads as one body.
        for (let fill = isEdge ? chin + 1 : chin; fill <= (isEdge ? y - 1 : y); fill++) {
          canvas.set(fill * SIZE + x, isEdge ? outline : skin);
        }
      }
      chin = null;
    }
  }
}

function writeSprite(canvas, file) {
  const xs = [...canvas.keys()].map((i) => i % SIZE);
  const ys = [...canvas.keys()].map((i) => (i / SIZE) | 0);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const width = Math.max(...xs) - left + 1;
  const height = Math.max(...ys) - top + 1;
  const zoom = Math.ceil(MIN_OUTPUT_SIDE / Math.max(width, height));

  const png = new PNG({ width: width * zoom, height: height * zoom });
  png.data.fill(0);
  for (const [i, color] of canvas) {
    const x0 = ((i % SIZE) - left) * zoom;
    const y0 = (((i / SIZE) | 0) - top) * zoom;
    const [r, g, b] = channels(color);
    for (let y = y0; y < y0 + zoom; y++) {
      for (let x = x0; x < x0 + zoom; x++) png.data.set([r, g, b, 255], (y * png.width + x) * 4);
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png, { deflateLevel: 9 }));
  return { width, height, centerX: SIZE / 2 - left };
}

function buildManifest(frames) {
  const lines = (rows) => rows.join('\n');
  return `/**
 * Generated by scripts/build-hero-sprites.js. Do not hand-edit.
 *
 * Metro requires static string literals in require(), so every tier of
 * every hero is spelled out below instead of built dynamically.
 */

import type { ImageSourcePropType } from 'react-native';

export type HeroRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface HeroDef {
  slug: string;
  name: string;
  rarity: HeroRarity;
}

/** One sprite's size in art pixels, and where the hero's middle sits in it. */
export interface HeroFrame {
  width: number;
  height: number;
  centerX: number;
}

export const HERO_DEFS: HeroDef[] = [
${lines(HEROES.map(([slug, name, rarity]) => `  { slug: '${slug}', name: '${name}', rarity: '${rarity}' },`))}
];

export const HERO_TIER_COUNT = ${TIERS};

export const HERO_SPRITES: Record<string, ImageSourcePropType[]> = {
${lines(HEROES.map(([slug]) => `  '${slug}': [\n${lines(frames[slug].map((_, i) => `    require('../assets/images/heroes-cut/${slug}/${tierFile(i + 1)}'),`))}\n  ],`))}
};

const HERO_FRAMES: Record<string, [width: number, height: number, centerX: number][]> = {
${lines(HEROES.map(([slug]) => `  '${slug}': [${frames[slug].map((f) => `[${f.width}, ${f.height}, ${f.centerX}]`).join(', ')}],`))}
};

const tierIndex = (tier: number) => Math.min(Math.max(Math.round(tier), 1), HERO_TIER_COUNT) - 1;

/** \`tier\` is 1-based, matching how it's stored/displayed; out-of-range clamps instead of throwing. */
export function getHeroSprite(slug: string, tier: number): ImageSourcePropType | null {
  return HERO_SPRITES[slug]?.[tierIndex(tier)] ?? null;
}

export function getHeroFrame(slug: string, tier: number): HeroFrame | null {
  const frame = HERO_FRAMES[slug]?.[tierIndex(tier)];
  return frame ? { width: frame[0], height: frame[1], centerX: frame[2] } : null;
}
`;
}

const frames = {};
for (const [slug] of HEROES) {
  const scenery = findSceneryColors(slug);
  frames[slug] = [];
  for (let tier = 1; tier <= TIERS; tier++) {
    const canvas = cutOut(slug, tier, scenery);
    frames[slug].push(writeSprite(canvas, path.join(OUTPUT, slug, tierFile(tier))));
  }
}
fs.writeFileSync(MANIFEST, buildManifest(frames));
console.log(`Built ${HEROES.length * TIERS} hero sprites.`);
