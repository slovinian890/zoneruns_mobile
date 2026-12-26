/**
 * A tiny pixel-art renderer. A hero is a pile of rounded shapes; each shape is
 * lit from the top left, snapped to a five-step colour ramp and outlined in a
 * dark shade of its own colour, the way a pixel artist would do it by hand.
 *
 * Coordinates are art pixels: x = 0 is the hero's middle, y = 0 the ground and
 * y goes negative upwards. Later shapes are drawn over earlier ones.
 */
const SIZE = 192;
const CENTER = SIZE / 2;
const GROUND = SIZE - 12;
const LIGHT = [-0.46, -0.66, 0.6];
const SUBSAMPLES = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c) => '#' + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => toHex(rgb(a).map((v, i) => lerp(v, rgb(b)[i], clamp(t))));

/** Outline, two shadows, base, light, highlight. Shadows lean violet, lights lean warm. */
const rampCache = new Map();
function ramp(hex) {
  if (!rampCache.has(hex)) {
    const shade = (keep, tint) => rgb(hex).map((v, i) => v * keep + rgb(tint)[i] * (1 - keep));
    rampCache.set(hex, [
      shade(0.26, '#1a1030'), shade(0.52, '#2c1c52'), shade(0.76, '#4a2f6e'),
      rgb(hex), shade(0.76, '#fff0c8'), shade(0.45, '#fffbea'),
    ]);
  }
  return rampCache.get(hex);
}

class Scene {
  constructor(scale = 1) {
    this.scale = scale;
    this.parts = [];
    this.nextGroup = 1;
  }

  /** Shapes in the same group melt into one body: no line is drawn between them. */
  group(draw) {
    this.current = this.nextGroup++;
    draw();
    this.current = null;
    return this;
  }

  add(hit, box, color, options = {}) {
    this.parts.push({ hit, box, ramp: ramp(color), group: this.current ?? this.nextGroup++, ...options });
    return this;
  }

  /** `power` above 2 squares the oval off. */
  oval(x, y, rx, ry, color, { rot = 0, power = 2, clip, ...options } = {}) {
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    const hit = (px, py) => {
      const dx = px - x;
      const dy = py - y;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      if (Math.abs(u) ** power + Math.abs(v) ** power > 1 || (clip && !clip(px, py))) return null;
      const nu = Math.sign(u) * Math.abs(u) ** (power - 1);
      const nv = Math.sign(v) * Math.abs(v) ** (power - 1);
      return [nu * cos - nv * sin, nu * sin + nv * cos];
    };
    const reach = Math.max(rx, ry) + 1;
    return this.add(hit, [x - reach, y - reach, x + reach, y + reach], color, options);
  }

  /** A tube through [x, y, radius] points: limbs, tails, horns, staffs. */
  tube(points, color, { smooth = true, clip, ...options } = {}) {
    const path = smooth && points.length > 2 ? spline(points) : points;
    const hit = (px, py) => {
      if (clip && !clip(px, py)) return null;
      let best = null;
      let depth = 1;
      for (let i = 1; i < path.length; i++) {
        const [ax, ay, ar] = path[i - 1];
        const [bx, by, br] = path[i];
        const length = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
        const t = clamp(((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / length);
        const r = Math.max(lerp(ar, br, t), 0.01);
        const dx = (px - lerp(ax, bx, t)) / r;
        const dy = (py - lerp(ay, by, t)) / r;
        const d = Math.hypot(dx, dy);
        if (d <= depth) [best, depth] = [[dx, dy], d];
      }
      return best;
    };
    const r = Math.max(...points.map((p) => p[2])) + 3;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    return this.add(hit, [Math.min(...xs) - r, Math.min(...ys) - r, Math.max(...xs) + r, Math.max(...ys) + r], color, options);
  }

  /** A flat shape. `bend(x, y)` returns its surface direction, for folds and facets. */
  poly(points, color, { bend = () => [-0.1, -0.1], ...options } = {}) {
    const hit = (px, py) => {
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside ? bend(px, py) : null;
    };
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    return this.add(hit, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], color, options);
  }

  /** Hand-placed pixels, e.g. eyes. (x, y) is the middle. Never scaled, so faces stay sharp. */
  stamp(rows, colors, x, y, { flip = false } = {}) {
    this.parts.push({ stamp: rows.map((row) => (flip ? [...row].reverse().join('') : row)), colors, x, y });
    return this;
  }

  render() {
    const color = new Array(SIZE * SIZE).fill(null);
    const owner = new Int32Array(SIZE * SIZE).fill(-1);
    const level = new Int8Array(SIZE * SIZE);
    const solid = this.parts.filter((part) => !part.stamp);
    const at = (x, y) => y * SIZE + x;

    solid.forEach((part, id) => {
      const [x0, y0, x1, y1] = part.box.map((v) => v * this.scale);
      for (let y = Math.max(0, Math.floor(y0 + GROUND)); y <= Math.min(SIZE - 1, Math.ceil(y1 + GROUND)); y++) {
        for (let x = Math.max(0, Math.floor(x0 + CENTER)); x <= Math.min(SIZE - 1, Math.ceil(x1 + CENTER)); x++) {
          let hits = 0;
          let nx = 0;
          let ny = 0;
          for (const [sx, sy] of SUBSAMPLES) {
            const n = part.hit((x + sx - CENTER) / this.scale, (y + sy - GROUND) / this.scale);
            if (n) [hits, nx, ny] = [hits + 1, nx + n[0], ny + n[1]];
          }
          if (hits < 2) continue;
          nx /= hits;
          ny /= hits;
          const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
          const light = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2] + (part.lift ?? 0);
          const step = light > 0.93 ? 5 : light > 0.76 ? 4 : light > 0.3 ? 3 : light > -0.12 ? 2 : 1;
          owner[at(x, y)] = id;
          level[at(x, y)] = part.glow ? Math.max(3, step) : Math.min(step, part.shiny === false ? 4 : 5);
        }
      }
    });

    const groupAt = (x, y) => (x < 0 || y < 0 || x >= SIZE || y >= SIZE || owner[at(x, y)] < 0 ? 0 : solid[owner[at(x, y)]].group);
    const isOver = (x, y, id) => groupAt(x, y) > 0 && groupAt(x, y) !== solid[id].group && owner[at(x, y)] > id && solid[owner[at(x, y)]].line !== false;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const id = owner[at(x, y)];
        if (id < 0) {
          // The outer line takes the colour of whatever it goes around.
          const next = [[0, 1], [1, 0], [-1, 0], [0, -1]].find(([dx, dy]) => groupAt(x + dx, y + dy) > 0);
          if (next) {
            const part = solid[owner[at(x + next[0], y + next[1])]];
            color[at(x, y)] = part.glow ? part.ramp[2] : part.ramp[0];
          }
          continue;
        }
        const part = solid[id];
        let step = level[at(x, y)];
        if (!part.glow) {
          const touches = isOver(x, y - 1, id) || isOver(x - 1, y, id) || isOver(x + 1, y, id) || isOver(x, y + 1, id);
          if (touches && part.line !== false) step = part.soft ? 1 : 0;
          else if (isOver(x, y - 2, id) || isOver(x - 1, y - 2, id)) step = Math.max(1, step - 1);
        }
        color[at(x, y)] = part.ramp[step];
      }
    }

    for (const { stamp, colors, x, y } of this.parts.filter((part) => part.stamp)) {
      const left = Math.round(x * this.scale + CENTER - stamp[0].length / 2);
      const top = Math.round(y * this.scale + GROUND - stamp.length / 2);
      stamp.forEach((row, dy) => [...row].forEach((key, dx) => {
        if (colors[key]) color[at(left + dx, top + dy)] = rgb(colors[key]);
      }));
    }
    return color;
  }
}

function spline(points) {
  const out = [];
  const get = (i) => points[clamp(i, 0, points.length - 1)];
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, d] = [get(i - 1), get(i), get(i + 1), get(i + 2)];
    for (let step = 0; step < 8; step++) {
      const t = step / 8;
      out.push([0, 1, 2].map((k) =>
        0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)));
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

module.exports = { Scene, SIZE, CENTER, clamp, lerp, mix };
