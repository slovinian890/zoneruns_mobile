/** Animals, monsters and machines. Each one is drawn from scratch, growing up over 15 levels. */
const { Scene, clamp, lerp, mix } = require('./engine');
const P = require('./parts');
const { both, GOLD, STEEL, WOOD, INK } = P;

const scene = (tier, from = 0.9) => new Scene(lerp(from, 1.1, (tier - 1) / 14));
const steps = (tier, from) => clamp((tier - from) / (15 - from));

function cape(s, color, y = -21, width = 17) {
  s.poly([[-7, y], [7, y], [width, -3], [width * 0.6, -1], [0, -2], [-width * 0.6, -1], [-width, -3]], color, { bend: (x) => [Math.sin(x * 0.7) * 0.7, 0.1] });
}

function dragon(t, p) {
  const s = scene(t, 0.8);
  if (t <= 2) {
    s.oval(0, -15, 12.5, 15.5, '#f7e8c8', { power: 2.15, clip: (x, y) => y < 0 });
    for (const [x, y, r] of [[-5, -20, 3], [5, -12, 3.4], [-3, -6, 2.2], [4, -24, 1.8]]) s.oval(x, y, r, r * 0.85, '#e8653c', { soft: true });
    if (t === 2) {
      s.poly([[-9, -19], [-5, -15.5], [-1.5, -19], [2, -15.5], [6, -19], [9, -16], [9, -11.5], [-9, -11.5]], '#3c1c2c', { lift: -0.5 });
      P.eyes(s, 4, -14.5, '#ffc83c', { kind: 'bead' });
    }
    return s;
  }
  const skin = mix('#d8553f', '#f0402c', p * 1.4);
  const q = steps(t, 3);
  P.batWings(s, { y: -19, span: lerp(17, 45, q), lift: lerp(12, 31, q), color: mix('#a8323c', '#ff8a2c', steps(t, 8)), bone: mix('#d8553f', t > 11 ? '#ffc83c' : '#c22c30', p) });
  s.group(() => {
    s.tube([[4, -5, 6], [16, -3.5, 4.6], [25, -5, 3.4], [30, -12, 2.2], [29, -17, 1.3]], skin);
  });
  s.poly([[29, -15], [24.5, -18], [29.5, -26], [34, -17.5]], mix('#8c2434', '#ffb02c', steps(t, 7)), { bend: (x) => [(x - 29) / 6, -0.2] });
  s.group(() => {
    both((d) => s.oval(d * 8, -6, 6.2, 6, skin));
    s.oval(0, -12, 10, 11.5, skin);
    s.tube([[0, -18, 7], [0, -26, 7]], skin, { smooth: false });
  });
  s.oval(0, -10, 6.4, 9, '#ffd98c', { shiny: false, soft: true, lift: 0.25 });
  for (const y of [-14.5, -11, -7.5, -4]) s.tube([[-5, y, 0.45], [5, y, 0.45]], '#d99a4c', { smooth: false, soft: true, line: false });
  both((d) => {
    s.oval(d * 8.5, -2.2, 5, 3, skin, { clip: (x, y) => y < 0.2 });
    for (const x of [5.5, 8.5, 11.5]) s.oval(d * x, -0.9, 1.1, 1.2, '#fff4dc', { line: false });
    s.tube([[d * 9, -17, 2.7], [d * 12.5, -13, 2.5], [d * 9.5, -10, 2.3]], skin);
  });
  const horn = lerp(4, 17, q);
  P.horns(s, 7, -40, horn, '#ffe9c4', { curl: 0.55, width: lerp(1.8, 3, q) });
  if (t > 5) both((d) => { for (const [x, y] of [[13.5, -34], [13, -29]]) s.tube([[d * (x - 2), y, 2.2], [d * (x + lerp(3, 7, q)), y - 2, 0.4]], mix('#a8323c', '#ffb02c', steps(t, 7)), { smooth: false }); });
  s.group(() => {
    s.oval(0, -34, 13.4, 10.6, skin, { power: 2.2 });
    s.oval(0, -28.5, 8.8, 6, skin);
  });
  s.oval(0, -26.6, 7, 3.8, '#ffcf94', { line: false, shiny: false });
  s.stamp(['k..k'], { k: '#7a2430' }, 0, -30);
  P.smile(s, -26.2, { kind: t > 8 ? 'fang' : 'smile' });
  P.eyes(s, 7, -34.5, '#ffc02c', { kind: t > 8 ? 'fierce' : 'round' });
  if (t > 10) P.crown(s, -43.5, 6.5, 6);
  if (t > 6) s.oval(0, -20, 2, 2.2, t > 12 ? '#5ce4ff' : '#ff9c2c', { glow: true });
  return s;
}

function kitsune(t, p) {
  const s = scene(t);
  const fur = t > 11 ? '#fff8f2' : mix('#d88c5c', '#ff8a34', p * 2);
  const flame = t > 11 ? '#5cc8ff' : '#fff6e8';
  const tails = t < 3 ? 1 : Math.min(9, t - 1);
  for (let i = 0; i < tails; i++) {
    const k = tails === 1 ? 0.8 : lerp(-1, 1, i / (tails - 1));
    const a = -Math.PI / 2 + k * 1.28;
    const r = lerp(24, 40, p) * (1 - Math.abs(k) * 0.06);
    const at = (m, w) => [Math.cos(a) * r * m + k * 4, -8 + Math.sin(a) * r * m, w];
    s.group(() => {
      s.tube([[0, -7, 2.4], at(0.45, 4), at(0.78, 6), at(1.12, 0.6)], fur);
    });
    s.tube([at(0.84, 4.6), at(1.12, 0.6)], flame, { smooth: false, line: false, clip: (x, y) => Math.hypot(x - k * 4, y + 8) > r * (0.86 + 0.05 * Math.sin((x + y) * 1.6)) });
  }
  sitting(s, fur, '#fff6e8', t > 11 ? '#ffd0c0' : '#5c3440');
  both((d) => {
    s.poly([[d * 4, -40], [d * 13.5, -36], [d * 14, -53]], fur, { bend: () => [d * 0.4, -0.3] });
    s.poly([[d * 7.5, -41], [d * 12, -39], [d * 12.5, -48]], t > 11 ? '#ff9c9c' : '#5c3440', { soft: true });
  });
  s.oval(0, -33, 14, 10.6, fur, { power: 2.1 });
  both((d) => s.oval(d * 6.4, -28.8, 7, 5, '#fff6e8', { line: false, shiny: false }));
  s.oval(0, -28, 5.6, 4.2, '#fff6e8', { line: false });
  s.stamp(['kkk', '.k.'], { k: INK }, 0, -30);
  P.smile(s, -26.6, { kind: 'cat', color: '#7a3c40' });
  P.eyes(s, 7, -33.6, t > 11 ? '#38a8ff' : '#e88c1c', { kind: t > 7 ? 'fierce' : 'round' });
  if (t > 5) { s.stamp(['.r.', 'rrr', '.r.'], { r: '#e83c4c' }, 0, -39); both((d) => s.stamp(['rr', '.r'], { r: '#e83c4c' }, d * 11.5, -29, { flip: d > 0 })); }
  if (t > 3) collar(s, '#e0344c', GOLD);
  if (t > 9) both((d) => foxfire(s, d * lerp(20, 26, p), -14, 1));
  return s;
}
function foxfire(s, x, y, k) {
  s.tube([[x, y, 3.6 * k], [x + 0.6, y - 5 * k, 2.4 * k], [x - 0.5, y - 10 * k, 0.4]], '#4cb4ff', { glow: true });
  s.tube([[x, y + 0.5, 1.8 * k], [x, y - 4 * k, 0.5]], '#e4f8ff', { glow: true, soft: true });
}
function sitting(s, fur, belly, paws) {
  s.group(() => {
    both((d) => s.oval(d * 7.5, -6, 6, 6, fur));
    s.oval(0, -13, 9.4, 12, fur);
  });
  s.oval(0, -15, 5.6, 7.6, belly, { line: false, shiny: false });
  both((d) => { s.tube([[d * 4, -13, 3.2], [d * 4, -4, 3]], fur, { smooth: false, soft: true }); s.oval(d * 4.4, -2, 3.9, 2.4, paws, { clip: (x, y) => y < 0.2 }); });
}
function collar(s, color, bell) {
  s.tube([[-8, -23, 1.7], [0, -20.8, 1.9], [8, -23, 1.7]], color);
  s.oval(0, -19, 2.4, 2.4, bell);
}

function whiskers(t, p) {
  const s = scene(t);
  const fur = mix('#8a8c9c', '#aebfec', p * 1.5);
  if (t > 5) cape(s, t > 10 ? '#7a4ce0' : '#d23c4a', -23, lerp(16, 22, p));
  s.tube([[8, -4, 3.6], [19, -5, 3.8], [24, -14, 3.6], [20, -23, 3.4], [25, -29, 2.4]], fur);
  s.oval(24.5, -28.5, 3.4, 3.4, '#ffffff', { line: false });
  sitting(s, fur, '#ffffff', '#ffffff');
  if (t > 7) { s.oval(0, -15.5, 8.6, 6.6, t > 11 ? GOLD : STEEL, { power: 2.6 }); both((d) => s.oval(d * 9, -18.5, 4.4, 3.8, t > 11 ? GOLD : STEEL)); s.stamp(['b.b', 'bbb', '.b.'], { b: '#3c6cf0' }, 0, -14); }
  if (t > 3) { P.sword(s, -14, -9, lerp(17, 34, p), { angle: -1.85, blade: '#dbe8ff' }); s.oval(-13.5, -9, 3.4, 3.2, '#ffffff'); }
  both((d) => {
    s.poly([[d * 3.5, -41], [d * 14, -36], [d * 13.6, -52]], fur, { bend: () => [d * 0.4, -0.3] });
    s.poly([[d * 7.4, -41.5], [d * 12, -39], [d * 12, -47.5]], '#ffa6b8', { soft: true });
  });
  s.oval(0, -33, 14.4, 11.4, fur, { power: 2.25 });
  s.poly([[-3, -45], [3, -45], [0, -36]], '#ffffff', { line: false });
  both((d) => s.oval(d * 3.2, -28.4, 4, 3.2, '#ffffff', { line: false, shiny: false }));
  s.stamp(['ppp', '.p.'], { p: '#f0708c' }, 0, -30);
  P.smile(s, -27.4, { kind: 'cat', color: '#5c4460' });
  both((d) => { for (const y of [-29.5, -26.5]) s.stamp(['wwww'], { w: '#f4f4ff' }, d * 14.5, y); });
  P.eyes(s, 6.8, -33.6, mix('#e8b020', '#3cb4ff', p * 1.6), { kind: 'round' });
  if (t > 1 && t <= 7) collar(s, '#c03440', GOLD);
  if (t > 9) P.crown(s, -43, 7, lerp(5, 8, p), GOLD, '#3c8cff');
  return s;
}

function bearBody(s, fur, belly, muzzle, ear) {
  both((d) => s.tube([[d * 9, -18, 4.4], [d * 14, -14, 4.6], [d * 16, -9, 4.4]], fur));
  s.group(() => { both((d) => s.oval(d * 7, -4.5, 6, 5, fur, { clip: (x, y) => y < 0.2 })); s.oval(0, -12, 11.5, 11, fur); });
  s.oval(0, -11, 7, 7.6, belly, { soft: true, shiny: false });
  both((d) => s.oval(d * 7.4, -3, 3, 2.7, belly, { soft: true, shiny: false }));
  both((d) => { s.oval(d * 11, -42, 5.2, 5, fur); s.oval(d * 11, -41.5, 2.8, 2.6, ear, { soft: true }); });
  s.oval(0, -32, 14.6, 12, fur, { power: 2.2 });
  s.oval(0, -28, 6.4, 5, muzzle, { soft: true });
  s.stamp(['kkkk', '.kk.'], { k: INK }, 0, -30.4);
}
function teddy(t, p) {
  const s = scene(t);
  const metal = t > 10 ? GOLD : STEEL;
  if (t > 6) cape(s, '#3c6ce0', -21, 19);
  bearBody(s, mix('#a87c5c', '#c98544', p * 2), '#f4d8a4', '#ffe8c0', '#f4a89c');
  P.smile(s, -26.2);
  P.eyes(s, 7, -33, '#6a4028', { kind: 'bead' });
  P.blush(s, 11, -28);
  if (t <= 3) s.stamp(['s.s', '.s.', 's.s'], { s: '#7a4a2c' }, -4, -14);
  if (t > 3) { s.oval(0, -14, 10, 7.6, metal, { power: 2.6 }); heartBadge(s, 0, -14); both((d) => s.oval(d * 11, -19.5, 5, 4.2, metal)); }
  else if (t > 1) { both((d) => s.oval(d * 4, -20.5, 3.6, 2.6, '#e0344c')); s.oval(0, -20.5, 1.8, 1.8, '#e0344c'); }
  if (t > 4) {
    s.oval(0, -35, 15.4, 11, metal, { power: 2.3, clip: (x, y) => y < -37.5 + Math.abs(x) * 0.12 });
    s.tube([[0, -46, 2.2], [0, -39, 1.4]], t > 10 ? '#fff0b0' : '#d8e4f4');
  }
  if (t > 5) {
    const top = lerp(-26, -40, p);
    s.tube([[20, -1, 1.4], [20, top, 1.4]], WOOD, { smooth: false });
    s.oval(20, top - 1, lerp(6, 9, p), lerp(4.5, 6.5, p), metal, { power: 4 });
    s.oval(17.5, -9, 4, 3.8, mix('#a87c5c', '#c98544', p * 2));
  }
  if (t > 2) P.shield(s, -17, -11, lerp(6.5, 10, p), t > 8 ? '#3c6ce0' : '#b0703c', t > 8 ? GOLD : '#7a4a2c', t > 8 ? '#ffe9a8' : undefined);
  if (t > 11) P.crown(s, -45, 7, 7);
  return s;
}
function heartBadge(s, x, y) { s.stamp(['r.r', 'rrr', '.r.'], { r: '#f0445c' }, x, y); }

function feralBear(t, p) {
  const s = scene(t, 0.88);
  const fur = mix('#86604a', '#7c4628', p * 1.5);
  const paint = t > 10 ? '#5cf0b4' : '#f0dcb4';
  if (t > 5) both((d) => { for (const [a, k] of [[-0.2, 0.85], [-0.6, 1], [-1, 0.9]]) s.tube([[d * 9, -19, 5], [d * (9 + Math.cos(a) * lerp(14, 24, p) * k), -19 + Math.sin(a) * lerp(14, 24, p) * k, 0.5]], mix('#5c3420', '#3c8c4c', steps(t, 7)), { smooth: false }); });
  bearBody(s, fur, mix(fur, '#ffd8a0', 0.4), mix(fur, '#ffe8c0', 0.62), '#d88c7c');
  if (t > 3) both((d) => s.oval(d * 10.5, -19.5, 6, 4.6, mix('#6c4a34', '#8c5a34', p)));
  if (t > 6) both((d) => { for (const [x, y, a] of [[12, -22, -1], [15, -20, -0.5], [15.5, -17, 0]]) s.tube([[d * x, y, 1.8], [d * (x + Math.cos(a) * lerp(4, 9, p)), y + Math.sin(a) * lerp(4, 9, p), 0.3]], '#fff0d4', { smooth: false }); });
  both((d) => { for (const x of [-3, 0, 3]) s.tube([[d * 16 + x, -6.5, 1.1], [d * 16.5 + x, -6.5 + lerp(3, 5.5, p), 0.3]], t > 10 ? '#8cffd0' : '#fff4dc', { smooth: false }); });
  if (t > 2) { for (const x of [-6, -2, 2, 6]) s.tube([[x, -20.5 + (6 - Math.abs(x)) * 0.3, 1.2], [x, -16 + (6 - Math.abs(x)) * 0.3, 0.3]], '#fff4dc', { smooth: false }); }
  P.eyes(s, 7, -33.5, t > 10 ? '#4cffb0' : '#ffb02c', { kind: t > 4 ? 'fierce' : 'round' });
  P.smile(s, -26, { kind: t > 4 ? 'fang' : 'flat' });
  if (t > 4) both((d) => s.stamp(['p..', 'pp.', '.pp'], { p: paint }, d * 11, -28.5, { flip: d > 0 }));
  if (t > 7) s.stamp(['p.p', 'p.p', '.p.'], { p: paint }, 0, -40);
  if (t > 8) both((d) => { const h = lerp(8, 20, steps(t, 8)); s.tube([[d * 6, -43, 2], [d * 11, -43 - h * 0.5, 1.7], [d * 10, -43 - h, 0.5]], '#d8b484'); s.tube([[d * 10.5, -43 - h * 0.45, 1.3], [d * (12 + h * 0.4), -43 - h * 0.8, 0.4]], '#d8b484', { smooth: false }); });
  return s;
}

function slime(t, p) {
  const s = scene(t, 0.72);
  const goo = t > 11 ? mix('#5cd84c', '#8c54f0', (t - 11) / 3) : mix('#8cc49c', '#5ce04c', p * 2);
  if (t > 5) for (const [x, k] of [[-27, 1], [28, 0.8]]) if (k === 1 || t > 8) { s.oval(x, -5 * k, 6.5 * k, 6 * k, goo, { power: 2.3, clip: (a, y) => y < 0.2 }); s.stamp(['k.k'], { k: INK }, x, -5 * k); }
  s.group(() => {
    s.oval(0, -14, 21, 19, goo, { power: 2.35, clip: (x, y) => y < 0.2 });
    s.oval(0, -4, 24, 5.5, goo, { clip: (x, y) => y < 0.2 });
    both((d) => s.oval(d * 15, -3.5, 6, 4, goo, { clip: (x, y) => y < 0.2 }));
  });
  s.oval(-11, -25, 4.4, 2.6, '#f4fff0', { rot: -0.6, line: false, glow: true });
  s.oval(-16, -19, 1.5, 1.8, '#f4fff0', { line: false, glow: true });
  if (t > 6) for (const [x, y, c] of [[13, -8, '#ff5c8c'], [-14, -9, '#ffd04c'], [14, -23, '#5cd0ff']].slice(0, t > 9 ? 3 : 2)) s.poly([[x, y - 3], [x + 3, y], [x, y + 3], [x - 3, y]], c, { soft: true, bend: (px) => [(px - x) / 3, -0.3] });
  P.eyes(s, 7, -16, mix(goo, '#143c24', 0.55), { kind: 'round' });
  P.smile(s, -9.5, { kind: t > 2 ? 'open' : 'smile', color: '#1c3c2c' });
  P.blush(s, 12, -12.5, '#ff9cb0');
  if (t > 2) P.crown(s, -31.5, lerp(6, 11, p), lerp(5, 10, p), t > 4 ? GOLD : '#c8ccd8');
  if (t > 10) { P.staff(s, 26, -34, { color: GOLD, orb: '#ff5c8c', orbSize: 4 }); s.oval(24, -11, 4, 3.6, goo); }
  return s;
}

function golem(t, p) {
  const s = scene(t, 0.84);
  const rock = mix('#8c8c94', '#7c88a8', p);
  const glow = t > 9 ? '#ffc83c' : '#5cd4ff';
  const stone = (x, y, rx, ry, k = 0) => s.oval(x, y, rx, ry, mix(rock, '#54506c', k), { power: 3.4, shiny: false });
  const spike = (x, y, a, r, w) => { const e = [x + Math.cos(a) * r, y + Math.sin(a) * r]; const n = [-Math.sin(a) * w, Math.cos(a) * w]; s.poly([[x + n[0], y + n[1]], [lerp(x, e[0], 0.7) + n[0], lerp(y, e[1], 0.7) + n[1]], e, [lerp(x, e[0], 0.7) - n[0], lerp(y, e[1], 0.7) - n[1]], [x - n[0], y - n[1]]], glow, { bend: (px, py) => ((px - x) * n[0] + (py - y) * n[1] > 0 ? [0.4, 0.3] : [-0.5, -0.5]), glow: true }); };
  if (t > 3) for (const [x, a, k] of [[-12, -2.2, 0.8], [12, -0.94, 0.8], [-5, -1.85, 1], [5, -1.29, 1]]) spike(x, -28, a, lerp(12, 27, steps(t, 4)) * k, lerp(2, 3.4, p));
  both((d) => { stone(d * 8, -4.5, 6, 5, 0.25); });
  stone(0, -19, 16, 13);
  both((d) => { stone(d * 19, -25, 7, 6.5); stone(d * 22, -11, lerp(5.5, 8, p), lerp(7, 8.5, p), 0.1); for (const x of [-3, 0.5, 4]) s.tube([[d * 22 + x, -6.5, 0.4], [d * 22 + x, -3.5, 0.4]], '#54506c', { line: false, smooth: false }); });
  stone(0, -33, 10.5, 7.8);
  if (t > 1) { s.group(() => { s.oval(0, -39, 10, 3.6, '#5cb84c', { clip: (x, y) => y < -37 + Math.sin(x * 1.3) }); both((d) => s.oval(d * 19, -30.5, 6.6, 3, '#5cb84c', { clip: (x, y) => y < -29 + Math.sin(x * 1.3) })); }); }
  if (t > 6) for (const [x, y, c] of [[-6, -42, '#ff8cb4'], [18, -33.5, '#ffe05c']]) { s.oval(x, y, 2.2, 2.2, c); s.stamp(['w'], { w: '#fff8d0' }, x, y); }
  P.eyes(s, 4.8, -33, glow, { kind: 'glow' });
  s.oval(0, -19, lerp(3, 5.4, p), lerp(3, 5.4, p), glow, { glow: true });
  for (const line of [[[-12, -24], [-9, -20], [-11, -16]], [[10, -12], [8, -15], [11, -18]]]) s.tube(line.map(([x, y]) => [x, y, 0.5]), t > 7 ? glow : '#4c4860', { smooth: false, line: false, glow: t > 7 });
  if (t > 11) P.crown(s, -40, 8, 7);
  return s;
}

function mech(t, p) {
  const s = scene(t, 0.86);
  const metal = t > 11 ? '#f6c04c' : mix('#a89888', '#c4d4e8', p * 2);
  const dark = '#4c5878';
  const light = t > 11 ? '#ff5cb4' : '#4ce4ff';
  if (t > 6) both((d) => {
    const w = lerp(16, 38, steps(t, 7));
    for (const [a, k] of [[0.35, 0.7], [-0.1, 0.9], [-0.55, 1]]) { const e = [d * (6 + Math.cos(a) * w * k), -22 + Math.sin(a) * w * k]; s.poly([[d * 6, -25], [e[0], e[1] - 3], [e[0] - d * 2, e[1] + 3.4], [d * 6, -17]], metal, { bend: (x, y) => [0, (y - e[1]) / 6 - 0.3] }); s.oval(e[0] - d * 3, e[1], 1.7, 1.7, light, { glow: true }); }
  });
  both((d) => { s.tube([[d * 5.5, -10, 2.4], [d * 6, -4, 2.4]], dark, { smooth: false }); s.oval(d * 6.5, -3, 5.6, 3.6, metal, { power: 3.5, clip: (x, y) => y < 0.2 }); });
  s.oval(0, -16, 10.5, 9, metal, { power: 4 });
  s.oval(0, -16, lerp(3.6, 5.2, p), lerp(3.6, 5.2, p), dark, { soft: true });
  s.oval(0, -16, lerp(2.2, 3.8, p), lerp(2.2, 3.8, p), light, { glow: true, line: false });
  both((d) => {
    s.tube([[d * 11, -20, 2.2], [d * 16, -15, 2.2], [d * 16.5, -10, 2.2]], dark);
    s.oval(d * 12, -21, 5, 4.4, metal, { power: 3 });
    if (t > 8) { s.tube([[d * 17.5, -11, 4], [d * 17.5, -24, 3.4]], metal, { smooth: false }); s.oval(d * 17.5, -26.5, 3.4, 2.2, light, { glow: true }); }
    else { s.oval(d * 17, -8.5, 4, 3.8, metal, { power: 2.6 }); s.stamp(['kk', 'kk'], { k: '#2c3450' }, d * 17, -6); }
  });
  s.tube([[0, -26, 3], [0, -23, 3]], dark, { smooth: false });
  if (t > 2 && t <= 12) { s.tube([[0, -44, 1], [0, -49, 1]], dark, { smooth: false }); s.oval(0, -51, 2.3, 2.3, t > 5 ? '#ff5468' : '#ffc84c', { glow: true }); }
  both((d) => s.oval(d * 14, -35, 3, 4.6, dark, { power: 3 }));
  if (t > 9) both((d) => s.tube([[d * 14, -38, 1.8], [d * 20, -50, 0.5]], light, { smooth: false, glow: true }));
  s.oval(0, -35, 14, 9.6, metal, { power: 4 });
  s.oval(0, -34.5, 11, 6.4, '#1c2444', { power: 4, soft: true, shiny: false, lift: -0.3 });
  if (t < 4) P.eyes(s, 5, -35, '#ffd04c', { kind: 'glow' });
  else { s.stamp(['.ll.', 'l..l'], { l: light }, -5, -35.5); s.stamp(['.ll.', 'l..l'], { l: light }, 5, -35.5); s.stamp(['l..l', '.ll.'], { l: light }, 0, -31.5); }
  if (t > 12) P.crown(s, -43.5, 7, 6, '#fff0b0', light);
  return s;
}

function tree(t, p) {
  const s = scene(t, 0.9);
  const leaf = mix('#6cb84c', '#3cc864', p);
  if (t <= 2) {
    s.oval(0, -3, 13, 4.6, '#8c5a3c', { clip: (x, y) => y < 0.2 });
    s.tube([[0, -5, 1.8], [-0.6, -12, 1.7], [0, -18, 1.5]], '#7cc85c');
    both((d) => s.oval(d * 6, -20 - (t === 2 ? 2 : 0), t === 2 ? 7.4 : 5.6, 3.4, leaf, { rot: -d * 0.45 }));
    if (t === 2) s.oval(0, -26, 3.4, 5, mix(leaf, '#ffffff', 0.2));
    P.eyes(s, 3.4, -2.8, '#3c2418', { kind: 'bead' });
    return s;
  }
  const bark = mix('#a06c44', '#8c5a3c', p);
  const r = lerp(12, 21, p);
  const crownY = lerp(-31, -42, p);
  const cloud = (color, k, dy) => s.group(() => { for (const [x, y, m] of [[-0.95, 0.12, 0.62], [0.95, 0.12, 0.62], [-0.52, -0.42, 0.7], [0.52, -0.42, 0.7], [0, -0.72, 0.66], [0, 0.05, 0.86]]) s.oval(x * r * k, crownY + dy + y * r * k, m * r * k, m * r * 0.86 * k, color, { shiny: false }); });
  cloud(mix(leaf, '#14503c', 0.4), 1.12, 3);
  s.group(() => {
    both((d) => s.tube([[d * 4, -7, 4], [d * 10, -2, 3], [d * 15, -0.5, 1.2]], bark, { clip: (x, y) => y < 0.2 }));
    s.tube([[0, -2, 10], [0, -12, 8.4], [0, -26, 7.4]], bark, { clip: (x, y) => y < 0.2 });
    both((d) => s.tube([[d * 6, -15, 2.6], [d * 13, -18, 2.3], [d * 15, -24, 1.5]], bark));
  });
  cloud(leaf, 1, -2);
  for (const [x, y] of [[-0.6, -0.5], [0.15, -0.95], [0.75, -0.2], [-0.95, 0.1], [0.4, -0.45]]) s.oval(x * r, crownY - 2 + y * r, r * 0.17, r * 0.1, mix(leaf, '#f0ffb0', 0.5), { line: false });
  if (t > 5) [[-0.8, -0.1], [0.7, -0.6], [0.05, -0.55], [1.05, 0.25], [-0.35, -0.95], [-1.15, 0.35], [0.45, 0.1]].slice(0, t - 4).forEach(([x, y]) => {
    if (t > 9) s.oval(x * r, crownY - 1 + y * r, 2.6, 2.7, GOLD, { glow: true });
    else { s.oval(x * r, crownY + y * r, 2.6, 2.5, '#ffb0d4', { line: false }); s.stamp(['y'], { y: '#ffe05c' }, x * r, crownY + y * r); }
  });
  P.eyes(s, 4.4, -13.5, t > 9 ? '#6cff9c' : '#4c2c1c', { kind: t > 9 ? 'glow' : 'bead' });
  P.smile(s, -8.5, { kind: t > 7 ? 'open' : 'smile', color: '#3c2018' });
  if (t > 4) both((d) => s.oval(d * 9, -1.5, 5, 2.2, '#5cb84c', { clip: (x, y) => y < 0.2 }));
  if (t > 11) { P.crown(s, crownY - r * 1.22, 8, 7); s.oval(0, -20, 2.2, 2.2, '#5cffc0', { glow: true }); }
  return s;
}

function mushroom(t, p) {
  const s = scene(t, 0.8);
  const cap = t > 10 ? mix('#e8384c', '#9c4cf0', (t - 10) / 4) : mix('#b88a6c', '#ec3c48', p * 2.4);
  const flesh = '#fbeed4';
  const w = lerp(17, 24, p);
  if (t > 4) for (const [x, k] of [[-22, 0.36], [23, 0.3], [-29, 0.24]].slice(0, t > 9 ? 3 : 2)) { s.tube([[x, -1.5, 3], [x, -7, 2.4]], flesh, { smooth: false, clip: (a, y) => y < 0.2 }); s.oval(x, -7.5, w * k, w * k * 0.8, cap, { clip: (a, y) => y < -6 }); s.stamp(['w'], { w: '#ffffff' }, x - 1, -10); }
  both((d) => { s.oval(d * 5, -2.4, 4.8, 3, '#c89c70', { clip: (x, y) => y < 0.2 }); s.tube([[d * 9, -14, 2.8], [d * 13, -10, 3]], flesh, { smooth: false }); });
  s.oval(0, -13, 10.5, 11.5, flesh, { power: 2.6, shiny: false });
  if (t > 6) s.poly([[-8.5, -8], [8.5, -8], [9, -4], [-9, -4]], mix(cap, '#2c1040', 0.2), { bend: (x) => [x / 10, 0] });
  P.eyes(s, 4.6, -14.5, '#6a3c2c', { kind: t > 10 ? 'round' : 'bead' });
  P.smile(s, -10, { kind: 'smile' });
  P.blush(s, 8, -11);
  s.oval(0, -21, w * 0.8, 4, mix(flesh, '#c08c64', 0.4), { shiny: false });
  s.oval(0, -22, w, lerp(16, 21, p), cap, { power: 2.25, clip: (x, y) => y < -21 + (1 - (x / w) ** 2) * 1.5 });
  for (const [x, y, r] of [[-0.55, -8, 3.6], [0.1, -13, 4.4], [0.62, -7, 3.2], [-0.2, -4, 2.2], [0.35, -3, 1.6]]) s.oval(x * w, -21 + y, r * lerp(0.8, 1.1, p), r * 0.8 * lerp(0.8, 1.1, p), '#fff8ec', { soft: true, shiny: false });
  if (t > 2) P.crown(s, -21 - lerp(16, 21, p) + 1, lerp(5, 8.5, p), lerp(5, 9, p), t > 3 ? GOLD : '#c8a878');
  if (t > 7) { P.staff(s, 16, -18, { color: WOOD, orb: '#c87cff', orbSize: 3 }); s.oval(14.5, -9.5, 3, 3, flesh); }
  return s;
}

function phoenix(t, p) {
  const s = scene(t, 0.78);
  const body = mix(t < 3 ? '#a89cac' : '#e87c4c', '#ff6a24', p * 1.5);
  const q = steps(t, 3);
  // Once it can fly it hangs in the air, with room below for its long tail.
  const up = t > 3 ? lerp(5, 15, q) : 0;
  const at = (y) => y - up;
  if (t > 3) for (const k of t > 8 ? [-1, 1, -0.5, 0.5, 0] : [-0.7, 0.7, 0]) {
    const end = [k * lerp(9, 17, q), -2.5 - Math.abs(k) * up * 0.35];
    s.tube([[k * 3, at(-9), 2.6], [k * lerp(6, 8, q), lerp(at(-9), end[1], 0.55), 2.6], [...end, 1.2]], mix('#ff7a2c', '#ffc83c', Math.abs(k)), { soft: true });
    if (t > 6) s.oval(end[0], end[1], 2.6, 2.6, t > 11 ? '#5cd4ff' : '#ffe26c', { glow: true });
  }
  if (t > 2) P.featherWings(s, { y: at(-18), span: lerp(16, 39, q), lift: lerp(5, 24, q), color: mix('#f08c50', '#ff7a24', p), tip: mix('#e05c3c', '#ffd23c', p), trim: t > 10 ? '#ffe06c' : '#ff5a2c', root: 6 });
  if (t <= 3) both((d) => { s.tube([[d * 4, -7, 1.3], [d * 4.4, -1.5, 1.3]], '#f0a02c', { smooth: false }); s.tube([[d * 2, -0.9, 1.1], [d * 7, -0.9, 1.1]], '#f0a02c', { smooth: false }); });
  if (t < 3) both((d) => s.oval(d * 11, -15, 3.6, 6, mix(body, '#5c4c74', 0.15), { rot: -d * 0.35 }));
  const crest = lerp(4, 15, p);
  for (const [k, m] of [[-0.5, 0.75], [0.5, 0.8], [0, 1]]) s.tube([[k * 4, at(-36), 2.6], [k * 11, at(-38) - crest * m * 0.6, 2.2], [k * 16 + 1.5, at(-39) - crest * m, 0.4]], t < 3 ? body : mix('#ff5a2c', '#ffcf3c', p));
  s.group(() => { s.oval(0, at(-15), 11, 11, body); s.oval(0, at(-28), 10.6, 9.8, body); });
  s.oval(0, at(-13), 7, 7.6, t < 3 ? '#e4dcdc' : '#ffd058', { line: false, shiny: false });
  if (t > 4) for (const [x, y] of [[-3, -16], [3, -16], [0, -12.5]]) s.stamp(['o.o', '.o.'], { o: '#f09030' }, x, at(y));
  both((d) => s.oval(d * 5, at(-27.5), 4.6, 4.8, t < 3 ? '#cfc4cc' : '#ffc070', { line: false, shiny: false }));
  P.eyes(s, 5.2, at(-28.5), t > 8 ? '#ff8c1c' : '#5c3424', { kind: t > 8 ? 'fierce' : 'round' });
  s.poly([[-3.4, at(-26.4)], [3.4, at(-26.4)], [0, at(-21)]], '#ffb42c', { bend: (x) => [x / 4, -0.2] });
  if (t > 9) s.oval(0, at(-19.5), 2.2, 2.2, '#5cd4ff', { glow: true });
  return s;
}

module.exports = {
  creatures: {
    'guardian-teddy': teddy, 'feral-bear': feralBear, 'king-slime': slime, 'rock-golem': golem, kitsune, 'fire-dragon': dragon,
    mech, 'world-tree': tree, 'mushroom-king': mushroom, phoenix, 'sir-whiskers': whiskers,
  },
};
