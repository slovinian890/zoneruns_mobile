/** Heroes with a face and hands. All share one small body; `dress` makes them who they are. */
const { Scene, lerp, mix } = require('./engine');
const P = require('./parts');
const { both, GOLD, STEEL, WOOD } = P;

const SKIN = '#f7c9a4';
const HEAD_Y = -33;

/** Hair is a cap over the skull that ends in a jagged fringe. */
function hair(s, style, color) {
  const fringe = (px, py) => {
    const ax = Math.abs(px);
    const zig = Math.abs(((px + 60.5) % 6) - 3) * 1.3;
    const edge = ax > 10.5 ? HEAD_Y + (style === 'short' || style === 'spiky' ? 0 : 7) : HEAD_Y - 6.5 + zig;
    return py < edge;
  };
  s.group(() => {
    if (style === 'spiky') {
      for (const [x, y, tx, ty] of [[-10, -38, -19, -43], [-8, -42, -14, -53], [-1, -44, -3, -58], [7, -42, 10, -54], [10, -38, 19, -44]]) {
        s.tube([[x, y, 5], [tx, ty, 0.4]], color, { smooth: false });
      }
    }
    s.oval(0, HEAD_Y - 1.5, 15, 13.2, color, { clip: fringe });
    if (style === 'long') both((d) => s.tube([[d * 13, HEAD_Y - 2, 2.6], [d * 14, HEAD_Y + 9, 2.8], [d * 12.5, HEAD_Y + 19, 1]], color));
    if (style === 'curly') for (const [x, y] of [[-12, -39], [-6, -45], [1, -47], [8, -44], [13, -38], [-14, -33], [14.5, -32]]) s.oval(x, y, 4.2, 4, color);
    if (style === 'buns') both((d) => { s.oval(d * 12, HEAD_Y - 11, 5, 5, color); s.tube([[d * 14, HEAD_Y, 2.6], [d * 17, HEAD_Y + 12, 3], [d * 14, HEAD_Y + 23, 0.8]], color); });
  });
}

function person(tier, dress) {
  const s = new Scene(0.94 + tier * 0.012);
  const look = { skin: SKIN, hairStyle: 'short', cloth: '#8a8aa0', trim: '#5d5d78', boots: '#5a3c34', iris: '#4a90e0', robe: false, ...dress };
  look.behind?.(s);
  if (look.cape) {
    s.poly([[-8, -22], [8, -22], [17, -3], [11, -1], [6, -4], [0, -1], [-6, -4], [-11, -1], [-17, -3]], look.cape, { bend: (x) => [Math.sin(x * 0.75) * 0.7, 0.15] });
  }
  if (look.hair && (look.hairStyle === 'long' || look.hairStyle === 'buns')) {
    s.oval(0, HEAD_Y + 5, 15.5, look.hairStyle === 'long' ? 17 : 11, mix(look.hair, '#2a1846', 0.22), { power: 2.8 });
  }

  if (look.robe) {
    s.poly([[-6.5, -22], [6.5, -22], [10, -11], [13, -1.5], [8, 0], [-8, 0], [-13, -1.5], [-10, -11]], look.cloth, {
      bend: (x, y) => [x / 13 + Math.sin(x * 1.15) * 0.22 * (y > -12 ? 1 : 0), (y + 16) / 34],
    });
    s.poly([[-12.6, -3.6], [12.6, -3.6], [13, -1.5], [8, 0], [-8, 0], [-13, -1.5]], look.trim, { line: false, bend: (x) => [x / 14, 0.1] });
    if (look.stripe) s.poly([[-2, -20], [2, -20], [2.6, -1], [-2.6, -1]], look.stripe, { soft: true });
  } else {
    both((d) => {
      s.tube([[d * 4.2, -10, 3.4], [d * 4.6, -4, 3]], look.legs ?? mix(look.cloth, '#241a3c', 0.5), { smooth: false });
      s.oval(d * 5.2, -2.4, 4.6, 3, look.boots, { clip: (x, y) => y < 0.2 });
    });
    s.oval(0, -15, 8.6, 8.2, look.cloth, { power: 2.8 });
    if (look.stripe) s.poly([[-2, -22], [2, -22], [2, -9], [-2, -9]], look.stripe, { soft: true });
  }
  if (look.armor) {
    s.oval(0, -17, 8.4, 6, look.armor, { power: 2.6 });
    both((d) => s.oval(d * 9, -20, 4.6, 3.8, look.armor));
  }
  if (look.belt) s.tube([[-8, -11.5, 1.3], [8, -11.5, 1.3]], look.belt, { smooth: false });
  if (look.gem) s.oval(0, -18.5, 1.9, 1.9, look.gem, { glow: true });
  look.held?.(s);
  both((d) => {
    const hand = look.handsInFront ? [6.6, -8.4] : [14.6, -10];
    s.tube([[d * 8.5, -19.5, 2.8], [d * 12, -15.5, 3.1], [d * (hand[0] < 10 ? 10 : 13.5), -12, look.robe ? 3.7 : 3]], look.sleeve ?? look.cloth);
    if (look.armor) s.oval(d * 9.5, -20.5, 4.2, 3.4, look.armor);
    s.oval(d * hand[0], hand[1], 2.8, 2.8, look.glove ?? look.skin);
  });

  if (look.head) look.head(s);
  else {
    if (!look.hood) both((d) => s.oval(d * 13.4, HEAD_Y + 2, 2.6, 3, look.skin));
    s.oval(0, HEAD_Y, 13.6, 12, look.skin, { power: 2.35, shiny: false });
    if (look.hair) hair(s, look.hairStyle, look.hair);
    if (look.hood) hood(s, look.hood);
    P.eyes(s, 5.4, HEAD_Y + 2.5, look.iris, { kind: look.eyes });
    if (look.mouth !== null) P.smile(s, HEAD_Y + 8, { kind: look.mouth });
    if (look.blush !== false) P.blush(s, 9, HEAD_Y + 6.5);
  }
  look.top?.(s);
  return s;
}

function hood(s, color) {
  const face = (x, y) => (x / 10.8) ** 2 + ((y - HEAD_Y - 2) / 9.6) ** 2 > 1;
  s.group(() => {
    s.oval(0, HEAD_Y - 0.5, 16, 14.6, color, { clip: face });
    s.tube([[0, HEAD_Y - 12, 5], [2.5, HEAD_Y - 17.5, 2.2], [6, HEAD_Y - 19, 0.5]], color);
  });
}

const grey = (color, p) => mix(mix(color, '#8d879c', 0.4), color, p * 2.2);
const wings = (tier, from, color, more = {}) => (s) => {
  if (tier < from) return;
  const q = (tier - from) / (15 - from);
  P.featherWings(s, { y: -19, span: lerp(18, 38, q), lift: lerp(8, 23, q), color, pairs: tier >= 13 ? 2 : 1, ...more });
};
const leather = (tier, from, color, bone) => (s) => {
  if (tier < from) return;
  const q = (tier - from) / (15 - from);
  P.batWings(s, { y: -19, span: lerp(20, 42, q), lift: lerp(12, 29, q), color, bone });
};

const people = {
  angel: (t, p) => person(t, {
    behind: wings(t, 2, '#f6f4ff', { tip: mix('#cfd6f4', GOLD, t > 9 ? 0.45 : 0), trim: t > 11 ? GOLD : undefined }),
    hair: grey('#f7cf5c', p), hairStyle: 'long', robe: true, cloth: grey('#f5f3ff', p + 0.2), trim: t > 5 ? GOLD : '#b9b6d8', stripe: t > 8 ? GOLD : undefined,
    belt: t > 3 ? GOLD : '#b9b6d8', gem: t > 9 ? '#5cc8ff' : undefined, iris: '#3f8cf0',
    held: (s) => { if (t > 6) harp(s, 16.5, -12, t > 11 ? GOLD : '#c98d44'); },
    top: (s) => { if (t > 3) P.halo(s, -52, lerp(7, 11, p)); },
  }),
  paladin: (t, p) => person(t, {
    behind: wings(t, 7, '#e9e2d0', { tip: '#c4ae86', trim: t > 11 ? GOLD : undefined }),
    hair: grey('#a8622e', p), cloth: t > 3 ? '#7d8fb4' : '#8c7a66', armor: t > 3 ? (t > 11 ? GOLD : STEEL) : undefined, cape: t > 5 ? '#d23c4a' : undefined,
    belt: WOOD, boots: t > 7 ? STEEL : '#6a4632', iris: '#3aa86a', gem: t > 9 ? '#ff5468' : undefined,
    held: (s) => {
      if (t > 1) P.sword(s, 15, -10, lerp(16, 34, p), { angle: -1.1, blade: t > 4 ? '#dbe8ff' : WOOD, hilt: t > 4 ? GOLD : '#6a4632', width: lerp(1.6, 2.6, p) });
    },
    top: (s) => {
      if (t > 2) P.shield(s, -15.5, -11, lerp(5.5, 8.5, p), t > 6 ? '#3d6fe0' : '#a5683c', t > 6 ? GOLD : STEEL, t > 6 ? '#ffe39a' : undefined);
      if (t > 10) P.crown(s, -43.5, 7, 5);
    },
  }),
  cherub: (t, p) => person(t, {
    behind: wings(t, 1, '#fff6fa', { tip: mix('#e4e0f4', '#ff9ec0', p) }),
    hair: grey('#c9793a', p), hairStyle: 'curly', cloth: '#fffafc', legs: SKIN, boots: t > 7 ? GOLD : SKIN, sleeve: SKIN, belt: t > 4 ? '#ff6f96' : '#d8b8c8', iris: '#8a5a34', mouth: 'open',
    held: (s) => { if (t > 2) bow(s, 18, -14, lerp(8, 14, p), t > 8 ? GOLD : '#c0703c', t > 5); },
    top: (s) => { if (t > 5) P.halo(s, -55, lerp(7, 10, p)); if (t > 10) heart(s, 0, -17, '#ff4d7e'); },
  }),
  'fallen-angel': (t, p) => person(t, {
    behind: wings(t, 2, mix('#6b6488', '#3a2c66', p), { tip: mix('#4a4468', '#9a6bff', p), trim: mix('#7d76a0', '#8f7ae0', p) }),
    hair: mix('#8a84a4', '#4a3a78', p), hairStyle: 'long', skin: '#eed3dc', robe: true, cloth: mix('#6e6888', '#33265a', p), trim: t > 6 ? '#9a6bff' : '#4a4468', stripe: t > 8 ? '#9a6bff' : undefined,
    belt: '#a98cff', gem: t > 7 ? '#c78cff' : undefined, iris: '#9a5cff', mouth: 'flat', blush: false,
    held: (s) => { if (t > 9) P.sword(s, 15, -10, lerp(20, 34, p), { angle: -1.05, blade: '#b48cff', hilt: '#4a3a78' }); },
    top: (s) => { if (t > 4) P.halo(s, -52, lerp(7, 11, p), t > 11 ? '#a86cff' : '#6a5a9c'); },
  }),
  cleric: (t, p) => person(t, {
    behind: wings(t, 8, '#f4fff8', { tip: '#9fe8cc' }),
    hair: grey('#f0c868', p), robe: true, cloth: grey('#f7fbff', p + 0.2), trim: t > 3 ? '#1fb48c' : '#8fa8a8', stripe: t > 5 ? '#1fb48c' : undefined, belt: t > 7 ? GOLD : '#7ca89c',
    iris: '#1fa87c', gem: t > 9 ? '#5cffc8' : undefined,
    held: (s) => { if (t > 1) P.staff(s, 19, lerp(-26, -43, p), { color: t > 10 ? GOLD : WOOD, orb: t > 4 ? '#5cffc0' : undefined, orbSize: lerp(2.6, 4, p), trim: t > 6 ? GOLD : undefined }); },
    top: (s) => {
      if (t > 3) book(s, -15.5, -12, '#1f9c80');
      if (t > 6) mitre(s, '#f7fbff', '#1fb48c');
      if (t > 11) P.halo(s, -62, 9);
    },
  }),
  'frost-mage': (t, p) => person(t, {
    behind: (s) => { if (t > 9) iceWings(s, lerp(24, 42, (t - 10) / 5)); },
    hair: mix('#c4cede', '#eef8ff', p), hairStyle: 'long', robe: true, cloth: mix('#8494b0', '#2f6fe4', p * 1.6), trim: t > 4 ? '#bfeaff' : '#5f7090', stripe: t > 8 ? '#bfeaff' : undefined, belt: '#d4f2ff',
    iris: '#38a8f4', skin: '#f9dccb', gem: t > 7 ? '#8cf0ff' : undefined,
    held: (s) => { if (t > 1) { P.staff(s, 19, lerp(-26, -42, p), { color: t > 9 ? '#8fc4f0' : WOOD }); crystal(s, 19, lerp(-26, -42, p), lerp(4, 8, p), '#8ce4ff'); } },
    top: (s) => { if (t > 3) wizardHat(s, mix('#6d7fa0', '#2458cc', p * 1.6), t > 8 ? '#bfeaff' : '#a8b8d0', p); },
  }),
  'sun-king': (t, p) => person(t, {
    behind: (s) => { if (t > 5) sunRays(s, lerp(20, 30, p)); wings(t, 10, '#ffb03c', { tip: '#ff6a2c', trim: '#ffe28a' })(s); },
    hair: grey('#f0592c', p), hairStyle: t > 6 ? 'long' : 'short', cloth: mix('#a08468', '#f2f0ff', 0.1 + p), armor: t > 4 ? GOLD : undefined, cape: t > 2 ? '#e0402c' : undefined, legs: '#8c4030', boots: t > 5 ? GOLD : '#6a4632', belt: '#e0402c',
    iris: '#f08a1c', gem: t > 6 ? '#ff5a3c' : undefined, skin: '#efb486',
    held: (s) => { if (t > 3) P.staff(s, 19, lerp(-28, -42, p), { color: GOLD, orb: '#ff8c2c', orbSize: lerp(2.8, 4.6, p), trim: t > 8 ? '#ffe28a' : undefined }); },
    top: (s) => { if (t > 1) P.crown(s, -43.5, lerp(6, 9, p), lerp(4, 8, p)); },
  }),
  'demon-king': (t, p) => person(t, {
    behind: leather(t, 8, mix('#8c2434', '#c42a30', p), '#4a1428'),
    hair: grey('#d42a38', p), hairStyle: 'spiky', skin: mix('#e8a888', '#e0705c', p), cloth: mix('#6a5c70', '#3a2038', p), armor: t > 4 ? mix('#4c3450', '#7a2038', p) : undefined, cape: t > 5 ? '#8c1c30' : undefined, belt: t > 7 ? GOLD : '#4a2c30',
    iris: '#ffb01c', eyes: t > 3 ? 'fierce' : undefined, mouth: t > 3 ? 'fang' : 'frown', blush: false, boots: '#33202c', gem: t > 7 ? '#ff6a2c' : undefined,
    held: (s) => { if (t > 2) axe(s, 21, lerp(-26, -42, p), lerp(7, 13, p), t > 9 ? '#ff7a4c' : STEEL); },
    top: (s) => { if (t > 1) P.horns(s, 10, -41, lerp(6, 20, p), '#f0e0c4', { curl: 0.7, width: lerp(2, 3.6, p) }); if (t > 11) P.crown(s, -45, 6, 5); },
  }),
  oracle: (t, p) => person(t, {
    behind: wings(t, 9, '#a8dcff', { tip: '#4c8cf4', trim: '#e4f6ff' }),
    hair: mix('#8c94ac', '#e8f2ff', p), hairStyle: 'long', robe: true, cloth: mix('#76809c', '#f0f6ff', p * 1.5), trim: '#3a86ea', stripe: t > 5 ? '#3a86ea' : undefined, belt: t > 7 ? GOLD : '#5c78a8',
    iris: '#3aa0ff', handsInFront: t > 2, gem: t > 6 ? '#5cd4ff' : undefined,
    held: (s) => { if (t > 2) s.oval(0, -10, lerp(4, 6, p), lerp(4, 6, p), mix('#9cb4e0', '#5cc4ff', p * 2), { glow: true }); },
    top: (s) => {
      if (t > 4) { s.poly([[-14, -44], [0, -47], [14, -44], [13, -40], [0, -42.5], [-13, -40]], '#3a86ea', { bend: (x) => [x / 16, -0.3] }); s.oval(0, -44, 2.2, 2.2, '#8cf0ff', { glow: true }); }
      if (t > 9) P.halo(s, -54, 10, '#8cd4ff');
    },
  }),
  'shadow-sovereign': (t, p) => person(t, {
    behind: (s) => { if (t > 7) shadowFlames(s, lerp(16, 34, (t - 8) / 7)); },
    hair: mix('#4a4a64', '#1f2450', p), hairStyle: 'spiky', skin: '#f0cdb8', cloth: mix('#565a74', '#1f2648', p), armor: t > 5 ? '#34407c' : undefined, cape: t > 3 ? '#26346c' : undefined, belt: '#3f9bff', boots: '#20223c',
    iris: '#3fb4ff', eyes: 'fierce', mouth: 'flat', blush: false, gem: t > 6 ? '#4cc4ff' : undefined,
    held: (s) => {
      if (t > 1) P.sword(s, 15, -10, lerp(15, 32, p), { angle: -0.95, blade: t > 7 ? '#4cb8ff' : STEEL, hilt: '#2c3a78' });
      if (t > 4) P.sword(s, -15, -10, lerp(15, 32, p), { angle: -2.19, blade: t > 7 ? '#4cb8ff' : STEEL, hilt: '#2c3a78' });
    },
    top: (s) => { if (t > 10) P.crown(s, -46, 7, 6, '#4c6ce0', '#8cf0ff'); },
  }),
  enchantress: (t, p) => person(t, {
    behind: (s) => { if (t > 6) butterfly(s, lerp(18, 40, (t - 7) / 8)); },
    hair: mix('#5c4468', '#8c3c9c', p), hairStyle: 'buns', robe: true, cloth: mix('#84708c', '#f27cbc', p * 1.8), trim: t > 4 ? '#ffd0e8' : '#64506c', stripe: t > 7 ? '#ffd0e8' : undefined, belt: '#8c3c9c',
    iris: '#c04ce0', gem: t > 6 ? '#ff5cb4' : undefined, mouth: 'smile',
    held: (s) => { if (t > 2) { P.staff(s, 19, lerp(-20, -36, p), { color: t > 9 ? GOLD : '#a86c9c' }); heart(s, 19, lerp(-24, -40, p), '#ff5c9c', lerp(0.9, 1.7, p)); } },
    top: (s) => { both((d) => { if (t > 3) s.oval(d * 12, -39, 2, 2, '#ffd0e8'); }); if (t > 10) P.crown(s, -43.5, 7, 6, GOLD, '#ff5cb4'); },
  }),
  'grim-reaper': (t, p) => person(t, {
    behind: leather(t, 10, '#2c4448', '#141e28'),
    robe: true, cloth: mix('#77707c', '#2c3040', p * 1.8), trim: t > 6 ? '#3fd890' : '#4c4a5c', stripe: undefined, belt: '#8c7a5c', glove: '#f0ead8', gem: t > 8 ? '#5cffa8' : undefined,
    held: (s) => { if (t > 1) scythe(s, 19, lerp(-40, -56, p), lerp(20, 32, p), t > 8 ? '#7cffc0' : STEEL); },
    head: (s) => {
      s.oval(0, HEAD_Y + 1, 12.5, 11.5, '#1c1826', { shiny: false, lift: -0.6 });
      skull(s, HEAD_Y + 3, 9.4, t > 5 ? '#4cffa0' : '#fff2b0', t > 3);
      hood(s, mix('#77707c', '#2c3040', p * 1.8));
      if (t > 12) P.crown(s, -46, 7, 6, '#5cc890', '#d2ffe4');
    },
  }),
  'lich-king': (t, p) => person(t, {
    behind: (s) => { leather(t, 9, '#6c4ca8', '#e8dcc4')(s); },
    robe: true, cloth: mix('#74687c', '#5a2c9c', p * 1.6), trim: t > 5 ? GOLD : '#54485c', stripe: t > 8 ? '#a66bff' : undefined, belt: t > 5 ? GOLD : '#54485c', glove: '#ece4d0', cape: t > 6 ? '#3c1c70' : undefined, gem: t > 6 ? '#ff5cf0' : undefined,
    held: (s) => { if (t > 2) P.staff(s, 19, lerp(-28, -44, p), { color: t > 8 ? '#e8dcc4' : WOOD, orb: '#b46cff', orbSize: lerp(3, 5, p), trim: t > 5 ? GOLD : undefined }); },
    head: (s) => {
      if (t > 6) both((d) => s.poly([[d * 7, -22], [d * 17, -25], [d * 18, -38], [d * 11, -29]], '#5a2c9c'));
      skull(s, HEAD_Y, 13, t > 3 ? '#c07cff' : '#8cb4d8', true);
      if (t > 1) P.crown(s, -43, lerp(6, 9.5, p), lerp(4, 9, p), t > 4 ? GOLD : '#8c8494', '#b46cff');
    },
  }),
  'pirate-captain': (t, p) => person(t, {
    behind: (s) => { if (t > 11) anchor(s); },
    hair: mix('#5c4a44', '#3c2430', p), hairStyle: 'long', skin: t > 13 ? '#8ce0c4' : '#e8b088', cloth: t > 4 ? '#c03440' : '#e8e8f0', armor: undefined, stripe: t > 4 ? '#f4eedc' : '#5c7ca8', cape: t > 5 ? mix('#3c4c84', '#1f7c74', p) : undefined, belt: t > 3 ? GOLD : WOOD, legs: '#3a3450', boots: '#4a2c28',
    iris: '#2c9c84', mouth: 'grin', blush: false, gem: undefined,
    held: (s) => { if (t > 1) { s.tube([[15, -10, 1.3], [21, -19, 1.8], [23, lerp(-24, -36, p), 0.6]], t > 9 ? '#7cf0d0' : '#dbe4f4'); s.tube([[12, -12, 1], [18, -9, 1]], GOLD, { smooth: false }); } },
    top: (s) => {
      if (t > 2) s.stamp(['kkkkkk', 'kkkkkk', '.kkkk.', '..kk..'], { k: '#1b1226' }, -5.4, HEAD_Y + 2.5);
      if (t > 2) s.tube([[-13, HEAD_Y - 3, 0.7], [13, HEAD_Y - 3, 0.7]], '#2a1a30', { smooth: false });
      if (t > 3) pirateHat(s, t > 7 ? '#33284c' : '#7a3c3c', t > 7 ? GOLD : '#e8d8b0', p);
      else s.oval(0, -40, 14.6, 7, '#c03440', { clip: (x, y) => y < -38 });
      if (t > 6) parrot(s, -15, -24);
    },
  }),
};

function skull(s, y, r, glow, teeth) {
  s.group(() => {
    s.oval(0, y - 1, r, r * 0.86, '#f0e8d4', { power: 2.3, shiny: false });
    s.oval(0, y + r * 0.62, r * 0.62, r * 0.42, '#f0e8d4', { power: 3, shiny: false });
  });
  const big = r > 11;
  const rows = big ? ['.kkkk.', 'kkkkkk', 'kkggkk', 'kkggkk', '.kkkk.'] : ['.kkk.', 'kkgkk', 'kggkk', '.kkk.'];
  s.stamp(rows, { k: '#241a34', g: glow }, -r * 0.42, y);
  s.stamp(rows, { k: '#241a34', g: glow }, r * 0.42, y, { flip: true });
  s.stamp(['.k', 'kk'], { k: '#5c4a5c' }, 0, y + r * 0.36);
  if (teeth) s.stamp(big ? ['k.k.k.k', 'k.k.k.k'] : ['k.k.k'], { k: '#6c5a68' }, 0, y + r * 0.8);
}

function harp(s, x, y, color) {
  for (const i of [-2, 0, 2]) s.tube([[x + i, y - 8, 0.45], [x + i, y + 5, 0.45]], '#fff4d0', { smooth: false, glow: true });
  s.tube([[x - 4, y - 10, 1.2], [x - 4.5, y, 1.4], [x, y + 6, 1.6], [x + 5, y + 1, 1.3], [x + 4.5, y - 7, 1.2], [x, y - 8, 1.1], [x - 4, y - 10, 1.4]], color);
}
function bow(s, x, y, r, color, arrow) {
  s.tube([[x - 3, y - r, 0.5], [x - 3, y + r, 0.5]], '#fff0f4', { smooth: false });
  s.tube([[x - 3, y - r, 0.8], [x + 2.5, y - r * 0.55, 1.4], [x + 4, y, 1.7], [x + 2.5, y + r * 0.55, 1.4], [x - 3, y + r, 0.8]], color);
  if (arrow) { s.tube([[x - 6, y, 0.8], [x + 9, y, 0.8]], WOOD, { smooth: false }); heart(s, x + 11, y, '#ff4d7e', 0.8); }
}
function heart(s, x, y, color, k = 1) {
  s.group(() => {
    both((d) => s.oval(x + d * 1.7 * k, y - 1 * k, 2.1 * k, 2 * k, color));
    s.poly([[x - 3.6 * k, y - 0.3 * k], [x + 3.6 * k, y - 0.3 * k], [x, y + 4 * k]], color);
  });
}
function book(s, x, y, color) {
  s.poly([[x - 5, y - 6], [x + 5, y - 6], [x + 5, y + 6], [x - 5, y + 6]], color, { bend: (px) => [(px - x) / 9, -0.2] });
  s.tube([[x, y - 3, 0.8], [x, y + 3, 0.8]], GOLD, { smooth: false });
  s.tube([[x - 2, y - 1, 0.8], [x + 2, y - 1, 0.8]], GOLD, { smooth: false });
}
function mitre(s, color, trim) {
  s.poly([[-9, -42], [-10, -51], [0, -60], [10, -51], [9, -42]], color, { bend: (x) => [x / 12, -0.2] });
  s.tube([[-9, -43.5, 1.6], [0, -44.8, 1.6], [9, -43.5, 1.6]], trim);
  s.tube([[0, -56, 0.9], [0, -47, 0.9]], trim, { smooth: false });
  s.tube([[-3, -52.5, 0.9], [3, -52.5, 0.9]], trim, { smooth: false });
}
function wizardHat(s, color, band, p) {
  const h = lerp(14, 24, p);
  s.tube([[0, -41, 9.5], [1, -41 - h * 0.45, 5.6], [4, -41 - h * 0.85, 2.6], [10, -41 - h, 0.6]], color, { clip: (x, y) => y < -40.5 });
  s.tube([[-9, -43, 1.5], [0, -42, 1.5], [9, -43, 1.5]], band);
  s.oval(0, -40.5, 19, 3.2, color);
}
function crystal(s, x, y, r, color) {
  const facet = (px) => (px < x ? [-0.6, -0.4] : [0.6, 0.2]);
  s.poly([[x, y - r * 1.9], [x + r * 0.8, y - r * 0.8], [x + r * 0.45, y + r * 0.6], [x - r * 0.45, y + r * 0.6], [x - r * 0.8, y - r * 0.8]], color, { bend: facet, glow: true });
}
function iceWings(s, span) {
  both((d) => {
    for (const [a, k] of [[1.35, 0.5], [0.85, 0.72], [0.1, 0.8], [-0.35, 1], [-0.8, 0.86]]) {
      const end = [d * (5 + Math.cos(a) * span * k), -20 + Math.sin(a) * span * k];
      const side = [-(end[1] + 20), end[0] - d * 5].map((v) => (v / (span * k)) * 3.6);
      const mid = [lerp(d * 5, end[0], 0.55), lerp(-20, end[1], 0.55)];
      s.poly([[d * 5, -20], [mid[0] + side[0], mid[1] + side[1]], end, [mid[0] - side[0], mid[1] - side[1]]], '#8cdcff', {
        bend: (x, y) => ((x - d * 5) * side[0] + (y + 20) * side[1] > 0 ? [0.5, 0.4] : [-0.5, -0.5]),
      });
    }
  });
}
function sunRays(s, r) {
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const k = i % 2 ? 0.86 : 1.05;
    s.tube([[Math.cos(a) * 12, HEAD_Y + Math.sin(a) * 12, 3.2], [Math.cos(a) * r * k, HEAD_Y + Math.sin(a) * r * k, 0.4]], i % 2 ? '#ff8c2c' : '#ffc83c', { smooth: false });
  }
}
function axe(s, x, top, r, color) {
  s.tube([[x, 0, 1.3], [x, top, 1.3]], '#6a4632', { smooth: false });
  both((d) => s.poly([[x, top + 4], [x + d * r * 0.75, top - r * 0.35], [x + d * r, top + 4], [x + d * r * 0.75, top + 8 + r * 0.35]], color, { bend: (px) => [(px - x) / r * 0.8, -0.35] }));
  s.oval(x, top + 4, 2.3, 2.3, GOLD);
}
function shadowFlames(s, r) {
  both((d) => {
    for (const [a, k] of [[-0.15, 0.8], [-0.55, 1], [-0.95, 0.95], [-1.3, 0.8]]) {
      const [cx, cy] = [Math.cos(a) * d, Math.sin(a)];
      s.tube([[cx * 6, -20 + cy * 6, 5.5], [cx * r * 0.6 + d * 2, -20 + cy * r * 0.6, 4], [cx * r * k, -24 + cy * r * k, 0.5]], '#3a4cb4', { soft: true });
    }
  });
}
function butterfly(s, span) {
  both((d) => {
    s.oval(d * (5 + span * 0.42), -12, span * 0.4, span * 0.3, '#c86cf0', { rot: d * 0.6 });
    s.oval(d * (5 + span * 0.46), -11.5, span * 0.2, span * 0.15, '#ffd0f0', { rot: d * 0.6, soft: true });
    s.oval(d * (5 + span * 0.52), -20 - span * 0.36, span * 0.56, span * 0.36, '#f27cc4', { rot: -d * 0.65 });
    s.oval(d * (5 + span * 0.62), -21 - span * 0.42, span * 0.28, span * 0.18, '#ffe0f4', { rot: -d * 0.65, soft: true });
  });
}
function scythe(s, x, top, reach, color) {
  s.tube([[x, 0, 1.3], [x + 1, top * 0.5, 1.3], [x, top, 1.4]], '#6a4a38');
  s.poly([[x + 3, top - 2], [x - reach * 0.45, top - 5], [x - reach * 0.85, top], [x - reach, top + 9], [x - reach * 0.72, top + 4], [x - reach * 0.4, top + 2], [x + 3, top + 3]], color, { bend: (px, py) => (py < top - 0.5 ? [-0.4, -0.7] : [0.3, 0.3]) });
}
function anchor(s) {
  s.group(() => {
    s.tube([[-24, -46, 1.8], [-24, -14, 1.8]], '#7c8ca8', { smooth: false });
    s.tube([[-32, -39, 1.5], [-16, -39, 1.5]], '#7c8ca8', { smooth: false });
    s.tube([[-37, -23, 0.8], [-32, -13, 2], [-24, -9, 2.4], [-16, -13, 2], [-11, -23, 0.8]], '#7c8ca8');
  });
}
function pirateHat(s, color, trim, p) {
  const w = lerp(17, 21, p);
  s.oval(0, -44, 11, 10, color, { clip: (x, y) => y < -42 });
  s.poly([[-w, -46], [-w * 0.55, -41], [0, -39.5], [w * 0.55, -41], [w, -46], [w * 0.5, -48.5], [0, -51], [-w * 0.5, -48.5]], color, { bend: (x) => [x / w * 0.7, -0.2] });
  s.tube([[-w, -46.3, 0.9], [-w * 0.5, -49, 1], [0, -51.3, 1], [w * 0.5, -49, 1], [w, -46.3, 0.9]], trim);
  s.stamp(['.www.', 'wkwkw', 'wwwww', '.w.w.'], { w: '#fff6e4', k: '#241a34' }, 0, -45);
  if (p > 0.6) s.tube([[8, -50, 1.4], [14, -59, 2.6], [22, -60, 0.7]], '#ff5a50');
}
function parrot(s, x, y) {
  s.tube([[x - 1, y + 2, 2], [x - 4, y + 9, 0.7]], '#2c78d8', { smooth: false });
  s.oval(x, y - 1, 3.6, 4.8, '#3cc85c');
  s.oval(x - 1.5, y, 2, 3.4, '#ffcf3c', { soft: true });
  s.oval(x + 0.5, y - 6, 3, 2.8, '#ff4c4c');
  s.stamp(['k'], { k: '#1b1226' }, x - 0.5, y - 6);
  s.stamp(['oo', '.o'], { o: '#ffc24c' }, x - 3.5, y - 5);
}

module.exports = { people };
