import type { SkPath } from '@shopify/react-native-skia';

import type { ParticleStyle } from '@/constants/hero-traits';

/** Everything the particle painter needs to know about this instant. */
export interface ParticleScene {
  style: ParticleStyle;
  time: number;
  /** How many float around while nothing is happening. */
  count: number;
  /** Side of one particle pixel. */
  pixel: number;
  centerX: number;
  /** The hero's middle, following it through the air. */
  heroX: number;
  heroY: number;
  groundY: number;
  /** Half the width and the full height of the space they roam. */
  spread: number;
  rise: number;
  /** 0 to 1 while the hero is powering up: pulls sparks inwards. */
  charge: number;
  /** Seconds since the last burst, and how big it was (0 = none yet). */
  burstAge: number;
  burstPower: number;
}

const BURST_SECONDS = 0.9;
const BURST_COUNT = 26;
const CHARGE_COUNT = 16;
const TAU = Math.PI * 2;

/** The same "random" number for the same seed, so particles need no stored state. */
function noise(seed: number): number {
  'worklet';
  const value = Math.sin(seed * 127.1 + 11.7) * 43758.5453;
  return value - Math.floor(value);
}

function addSquare(path: SkPath, x: number, y: number, side: number) {
  'worklet';
  path.addRect({ x: x - side / 2, y: y - side / 2, width: side, height: side });
}

function addPlus(path: SkPath, x: number, y: number, pixel: number, arm: number) {
  'worklet';
  const length = pixel * (1 + arm * 2);
  path.addRect({ x: x - pixel / 2, y: y - length / 2, width: pixel, height: length });
  if (arm > 0) {
    const wing = pixel * arm;
    path.addRect({ x: x - pixel / 2 - wing, y: y - pixel / 2, width: wing, height: pixel });
    path.addRect({ x: x + pixel / 2, y: y - pixel / 2, width: wing, height: pixel });
  }
}

function addHeart(path: SkPath, x: number, y: number, pixel: number) {
  'worklet';
  const left = x - pixel * 2.5;
  const top = y - pixel * 2;
  path.addRect({ x: left + pixel * 0.5, y: top, width: pixel * 1.5, height: pixel });
  path.addRect({ x: left + pixel * 3, y: top, width: pixel * 1.5, height: pixel });
  path.addRect({ x: left, y: top + pixel, width: pixel * 5, height: pixel });
  path.addRect({ x: left + pixel, y: top + pixel * 2, width: pixel * 3, height: pixel });
  path.addRect({ x: left + pixel * 2, y: top + pixel * 3, width: pixel, height: pixel });
}

function addIdle(path: SkPath, scene: ParticleScene, front: boolean) {
  'worklet';
  const { style, time, pixel, centerX, groundY, spread, rise } = scene;

  for (let i = 0; i < scene.count; i++) {
    const phase = noise(i + 1);
    const period = 2.8 + noise(i + 41) * 2.6;
    const clock = time / period + phase;
    const life = clock - Math.floor(clock);
    const seed = i * 17 + Math.floor(clock) * 3.7;
    const a = noise(seed);
    const b = noise(seed + 0.31);
    const swell = Math.sin(life * Math.PI);
    let isFront = i % 3 === 0;

    if (style === 'tech') {
      // Data bits circling the hero: in front on the near side, behind on the far side.
      const angle = (life + a) * TAU;
      isFront = Math.sin(angle) > 0;
      if (isFront !== front) continue;
      const x = centerX + Math.cos(angle) * spread * (0.55 + b * 0.35);
      const y = groundY - rise * (0.15 + a * 0.7) + Math.sin(angle) * rise * 0.07;
      addSquare(path, x, y, pixel * (isFront ? 1.5 : 1));
      continue;
    }
    if (isFront !== front) continue;

    const homeX = centerX + (a - 0.5) * 2 * spread;
    if (style === 'holy') {
      addPlus(path, homeX, groundY - rise * (0.12 + b * 0.85), pixel, swell > 0.8 ? 2 : swell > 0.4 ? 1 : 0);
    } else if (style === 'snow' || style === 'leaf') {
      const drift = Math.sin(life * 7 + b * TAU) * spread * (style === 'leaf' ? 0.16 : 0.07);
      const size = pixel * (life > 0.9 || life < 0.08 ? 0.8 : 1 + b);
      if (style === 'snow') addSquare(path, homeX + drift, groundY - rise * (1 - life), size);
      else path.addRect({ x: homeX + drift, y: groundY - rise * (1 - life), width: size * 1.8, height: size });
    } else if (style === 'heart') {
      const y = groundY - rise * (0.15 + life * 0.8);
      const x = homeX + Math.sin(life * 6 + b * TAU) * pixel * 3;
      if (b > 0.45) addHeart(path, x, y, pixel * 0.9 * Math.min(1, swell * 1.8));
      else addSquare(path, x, y, pixel * swell * 1.5);
    } else if (style === 'wisp') {
      // Souls spiral upwards around the hero, tapering to nothing.
      const angle = life * 7 + b * TAU;
      const x = centerX + Math.cos(angle) * spread * (0.9 - life * 0.4);
      const y = groundY - rise * life;
      addSquare(path, x, y, pixel * 2.2 * swell);
      addSquare(path, x - Math.cos(angle + 0.5) * pixel * 2, y + pixel * 3, pixel * 1.3 * swell);
    } else {
      // ember, spore, bubble: all rise, at their own pace and with their own sway.
      const climb = style === 'ember' ? life * (0.55 + b * 0.5) : life * (0.4 + b * 0.5);
      const swing = style === 'ember' ? pixel * 3 : pixel * 6;
      const x = homeX + Math.sin(life * (style === 'ember' ? 9 : 5) + b * TAU) * swing;
      const size = style === 'ember' ? pixel * 2.6 * (1 - life) : pixel * (1 + b * 1.4) * Math.min(1, swell * 2.2);
      addSquare(path, x, groundY - rise * climb, size);
    }
  }
}

function addCharge(path: SkPath, scene: ParticleScene, front: boolean) {
  'worklet';
  if (scene.charge <= 0.02) return;
  for (let i = 0; i < CHARGE_COUNT; i++) {
    if ((i % 2 === 0) !== front) continue;
    const clock = scene.time * 1.9 + noise(i + 77);
    const life = clock - Math.floor(clock);
    const angle = noise(i * 5 + Math.floor(clock)) * TAU;
    const distance = scene.spread * 1.15 * (1 - life) * (1 - life);
    addSquare(
      path,
      scene.heroX + Math.cos(angle) * distance,
      scene.heroY + Math.sin(angle) * distance,
      scene.pixel * (1 + life * 1.4) * scene.charge,
    );
  }
}

function addBurst(path: SkPath, scene: ParticleScene, front: boolean) {
  'worklet';
  if (scene.burstPower <= 0 || scene.burstAge > BURST_SECONDS) return;
  const life = scene.burstAge / BURST_SECONDS;
  const reach = 1 - Math.exp(-4.5 * life);
  const count = Math.round(BURST_COUNT * Math.min(1, 0.35 + scene.burstPower * 0.65));
  for (let i = 0; i < count; i++) {
    if ((i % 2 === 0) !== front) continue;
    const angle = (i / count) * TAU + noise(i + 5) * 0.5;
    const distance = scene.spread * (0.55 + noise(i + 9) * 0.75) * reach * scene.burstPower;
    const x = scene.heroX + Math.cos(angle) * distance;
    const y = Math.min(scene.groundY, scene.heroY + Math.sin(angle) * distance * 0.9 + life * life * scene.rise * 0.22);
    const size = scene.pixel * 3 * (1 - life) * (0.6 + noise(i + 3) * 0.6);
    if (scene.style === 'heart' && i % 4 === 0) addHeart(path, x, y, size * 0.45);
    else if (scene.style === 'holy' && i % 3 === 0) addPlus(path, x, y, size * 0.6, 1);
    else addSquare(path, x, y, size);
  }
}

/** Paints one layer, in front of the hero or behind it, into an empty path. */
export function drawParticles(path: SkPath, scene: ParticleScene, front: boolean) {
  'worklet';
  addIdle(path, scene, front);
  addCharge(path, scene, front);
  addBurst(path, scene, front);
}
