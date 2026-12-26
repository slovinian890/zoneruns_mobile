/** Pieces several heroes share: eyes, wings, headgear and things to hold. */
const { lerp, mix } = require('./engine');

const both = (draw) => { draw(-1); draw(1); };
const GOLD = '#f2b83c';
const STEEL = '#b4c2d8';
const WOOD = '#9a6238';
const INK = '#1b1226';

function eyes(s, x, y, iris, { kind = 'round' } = {}) {
  const colors = { k: INK, w: '#ffffff', a: iris, b: mix(iris, '#140c24', 0.45), c: mix(iris, '#ffffff', 0.45) };
  const looks = {
    round: ['.kkk.', 'kwwbk', 'kwbbk', 'kbaak', 'kacak', '.kkk.'],
    bead: ['.kk.', 'kwkk', 'kkkk', 'kkkk', '.kk.'],
    fierce: ['kk....', 'kkkk..', 'kwbkkk', 'kwaakk', '.kcak.', '..kk..'],
    calm: ['k...k', '.kkk.'],
    glow: ['.aa.', 'acca', 'acca', '.aa.'],
    slit: ['.aaa.', 'awkaa', 'aakab', 'aakab', '.abb.'],
  };
  s.stamp(looks[kind], colors, -x, y);
  s.stamp(looks[kind], colors, x, y, { flip: kind === 'fierce' || kind === 'slit' });
}

function smile(s, y, { kind = 'smile', color = '#5a2436' } = {}) {
  const looks = {
    smile: ['k..k', '.kk.'], open: ['kkkk', 'krrk', '.kk.'], flat: ['kkk'], frown: ['.kk.', 'k..k'],
    cat: ['..kk..', 'k.kk.k', '.k..k.'], fang: ['kkkkkk', '.w..w.'], grin: ['kwwwwk', '.kkkk.'],
  };
  s.stamp(looks[kind], { k: color, r: '#f0748a', w: '#ffffff' }, 0, y);
}

function blush(s, x, y, color = '#ff9aa2') {
  both((d) => s.stamp(['bb'], { b: color }, d * x, y));
}

/** Overlapping feathers fanned out from a bent arm. */
function featherWings(s, { y, span, lift, color, tip = color, trim, pairs = 1, root = 4 }) {
  const fan = (d, oy, reach, rise) => {
    const arm = [[d * root, oy, 2.6], [d * (root + reach * 0.42), oy - rise, 3], [d * (root + reach * 0.72), oy - rise * 0.92, 1.8]];
    const along = (t) => (t < 0.5 ? [0, 1].map((k) => lerp(arm[0][k], arm[1][k], t * 2)) : [0, 1].map((k) => lerp(arm[1][k], arm[2][k], t * 2 - 1)));
    const row = (count, from, to, size, width, shade) => {
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const [x, py] = along(lerp(from, to, t));
        const angle = lerp(1.55, 0.02, t ** 0.9);
        const length = reach * size * lerp(0.6, 1, Math.sin(t * 2.2 + 0.35));
        const end = [x + d * Math.cos(angle) * length, py + Math.sin(angle) * length];
        s.tube([[x, py, width * 0.7], [lerp(x, end[0], 0.6), lerp(py, end[1], 0.6), width], [...end, width * 0.45]], shade(t), { smooth: false, soft: true, shiny: false, lift: 0.22 });
      }
    };
    row(Math.round(6 + reach / 10), 0.04, 1, 0.5, lerp(1.7, 3.5, reach / 50), (t) => mix(color, tip, 0.35 + t * 0.65));
    row(Math.round(4 + reach / 14), 0.12, 0.92, 0.26, lerp(1.7, 3.2, reach / 50), () => color);
    s.tube(arm, trim ?? mix(color, '#ffffff', 0.25), { soft: true });
  };
  both((d) => {
    if (pairs > 1) fan(d, y + 7, span * 0.72, lift * 0.3);
    fan(d, y, span, lift);
  });
}

/** Leathery wings: a skin stretched between finger bones. */
function batWings(s, { y, span, lift, color, bone, root = 4 }) {
  both((d) => {
    const bold = lerp(0.55, 1, (span - 16) / 26);
    const wrist = [d * (root + span * 0.42), y - lift];
    const tips = [[1, -0.42], [0.92, 0.12], [0.64, 0.42], [0.3, 0.46]].map(([a, b]) => [d * (root + span * a), y + (b < 0 ? b * lift : b * span * 0.62)]);
    const shoulder = [d * root, y];
    const edge = [wrist, tips[0]];
    for (let i = 1; i < tips.length; i++) {
      const [a, b] = [tips[i - 1], tips[i]];
      for (const t of [0.25, 0.5, 0.75]) {
        const sag = Math.sin(t * Math.PI) * 0.24;
        edge.push([0, 1].map((k) => lerp(lerp(a[k], b[k], t), wrist[k], sag)));
      }
      edge.push(b);
    }
    edge.push([d * root, y + span * 0.16], shoulder);
    const angleOf = (x, py) => Math.atan2(py - wrist[1], (x - wrist[0]) * d);
    s.poly(edge, color, {
      shiny: false,
      bend: (x, py) => [d * 0.55 * Math.sin(angleOf(x, py) * 6.5), 0.25 + 0.3 * Math.cos(angleOf(x, py) * 3)],
    });
    for (const tip of span < 26 ? [tips[0], tips[2]] : tips) s.tube([[...wrist, 1.5 * bold], [...tip, 0.6 * bold]], bone, { smooth: false, soft: true });
    s.tube([[...shoulder, 2.4], [d * (root + span * 0.2), y - lift * 0.42, 2 * bold], [...wrist, 1.7 * bold]], bone, { soft: true });
    s.tube([[...wrist, 1.5], [wrist[0] + d * 0.5, wrist[1] - 5, 0.4]], mix(bone, '#fff4d8', 0.6), { smooth: false });
  });
}

function halo(s, y, rx, color = GOLD) {
  const ring = (px, py) => (px / (rx - 2)) ** 2 + ((py - y) / 2.3) ** 2 > 1;
  s.oval(0, y, rx, 4, color, { clip: ring, glow: true });
}

function crown(s, y, width, height, color = GOLD, gem = '#ff4d6a') {
  const w = width;
  s.poly([[-w, y], [-w - 1, y - height], [-w * 0.5, y - height * 0.5], [0, y - height * 1.3], [w * 0.5, y - height * 0.5], [w + 1, y - height], [w, y]], color, {
    bend: (x) => [x / w * 0.8, -0.35],
  });
  s.oval(0, y - height * 0.35, 1.5, 1.5, gem);
}

function horns(s, x, y, length, color, { curl = 0.4, width = 2.6 } = {}) {
  both((d) => s.tube([[d * x, y, width], [d * (x + length * 0.42), y - length * 0.42, width * 0.75], [d * (x + length * curl), y - length, 0.5]], color));
}

function staff(s, x, top, { color = WOOD, orb, orbSize = 3.4, trim } = {}) {
  s.tube([[x, 0, 1.2], [x, top, 1.2]], color, { smooth: false });
  if (trim) {
    s.tube([[x, top + 1, 1], [x - 4.5, top - 3, 1.3], [x - 3.5, top - 8, 0.7]], trim);
    s.tube([[x, top + 1, 1], [x + 4.5, top - 3, 1.3], [x + 3.5, top - 8, 0.7]], trim);
  }
  if (orb) s.oval(x, top - 4, orbSize, orbSize, orb, { glow: true });
}

/** From the hand at (x, y), pointing along `angle` (0 = right, negative = up). */
function sword(s, x, y, length, { angle = -1.25, blade = STEEL, hilt = GOLD, width = 2 } = {}) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const along = (t, side = 0) => [x + cos * t - sin * side, y + sin * t + cos * side];
  s.poly([along(2, -width), along(length - 3, -width), along(length), along(length - 3, width), along(2, width)], blade, {
    bend: (px, py) => ((px - x) * -sin + (py - y) * cos < 0 ? [-0.45, -0.6] : [0.35, 0.3]),
  });
  s.tube([[...along(-3), 1.1], [...along(1), 1.1]], WOOD, { smooth: false });
  s.tube([[...along(2, -4), 1.2], [...along(2, 4), 1.2]], hilt, { smooth: false });
}

function shield(s, x, y, size, color, trim, badge) {
  const shape = (k) => [[-size * k, -size * k], [size * k, -size * k], [size * k, size * 0.25 * k], [0, size * 1.3 * k], [-size * k, size * 0.25 * k]].map(([a, b]) => [x + a, y + b]);
  s.poly(shape(1), trim, { bend: (px) => [(px - x) / size * 0.7, -0.3] });
  s.poly(shape(0.7), color, { bend: (px) => [(px - x) / size * 0.8, -0.1], soft: true });
  if (badge) {
    s.group(() => {
      s.tube([[x, y - size * 0.45, 0.9], [x, y + size * 0.6, 0.9]], badge, { smooth: false });
      s.tube([[x - size * 0.42, y - size * 0.08, 0.9], [x + size * 0.42, y - size * 0.08, 0.9]], badge, { smooth: false });
    });
  }
}

module.exports = { both, eyes, smile, blush, featherWings, batWings, halo, crown, horns, staff, sword, shield, GOLD, STEEL, WOOD, INK };
