/**
 * Draws the animated frames that go around a profile photo.
 *
 *   npm install --no-save sharp
 *   node scripts/build-avatar-frames.js [slug ...]      (from react/Runner)
 *
 * Out: assets/images/avatar-frames/<slug>.webp         (the loop)
 *      assets/images/avatar-frames/<slug>-still.webp   (one picture, for lists and reduced motion)
 *
 * They're drawn ahead of time, so on the phone a frame is only a picture that
 * plays: it looks the same on iPhone and Android and costs next to nothing.
 * components/ui/avatar.tsx shows them, FRAME_SCALE there has to match PHOTO here.
 *
 * Every drawing gets `t`, which goes from 0 to 1 over one loop. Anything that
 * moves has to be back where it started at 1, or the loop jumps.
 */
const { Buffer } = require('buffer');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const OUTPUT = path.join(ROOT, 'assets/images/avatar-frames');

/** The drawings are laid out on this many units. */
const SIZE = 288;
/** Pixels of the finished pictures: sharp around the 54 pt photo on a profile, on the densest screens. */
const PIXELS = 240;
const C = SIZE / 2;
/** Radius of the photo. The picture is 1.5 times as wide as the photo. */
const PHOTO = SIZE / 3;
const TAU = Math.PI * 2;

const CanvasKitInit = require(require.resolve('canvaskit-wasm/bin/canvaskit.js', { paths: [ROOT] }));

// ------------------------------------------------------------------ helpers --

/** Shared by all shaders. q is the point measured in photo radiuses, so the photo's edge is at length 1. */
const SKSL_HEAD = `
uniform float t;
const float PI = 3.14159265;
const float TAU = 6.2831853;
float hash(float2 p) { return fract(sin(dot(p, float2(127.1, 311.7))) * 43758.5453); }
// Smooth noise that repeats after 'per' cells, so it can go around the photo and loop in time.
float noise(float2 p, float2 per) {
  float2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float2 a = mod(i, per), b = mod(i + 1.0, per);
  return mix(mix(hash(a), hash(float2(b.x, a.y)), f.x), mix(hash(float2(a.x, b.y)), hash(b), f.x), f.y);
}
float fbm(float2 p, float2 per) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < 4; i++) { sum += amp * noise(p, per); p *= 2.0; per *= 2.0; amp *= 0.5; }
  return sum;
}
// Angle around the photo from 0 to 1, starting at the bottom.
float around(float2 q) { return fract(atan(q.x, q.y) / TAU + 1.0); }
half4 light(float3 color, float a) { a = clamp(a, 0.0, 1.0); return half4(half3(clamp(color, 0.0, 1.0)) * a, a); }
half4 over(half4 top, half4 under) { return top + under * (1.0 - top.a); }
`;

function randomFrom(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const wave = (x) => 0.5 + 0.5 * Math.sin(x * TAU);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (from, to, x) => {
  const k = clamp01((x - from) / (to - from));
  return k * k * (3 - 2 * k);
};
const mod1 = (x) => ((x % 1) + 1) % 1;
/** Shortest way around a circle of length 1. */
const gap = (a, b) => Math.abs(mod1(a - b + 0.5) - 0.5);

function toolsFor(CK, canvas) {
  const color = (hex, a = 1) => {
    const n = parseInt(hex.slice(1), 16);
    return CK.Color4f((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, a);
  };
  const paint = ({ fill, a = 1, stroke, blur, shader, add }) => {
    const p = new CK.Paint();
    p.setAntiAlias(true);
    if (fill) p.setColor(color(fill, a));
    if (shader) {
      p.setShader(shader);
      p.setAlphaf(a);
    }
    if (stroke) {
      p.setStyle(CK.PaintStyle.Stroke);
      p.setStrokeWidth(stroke);
      p.setStrokeCap(CK.StrokeCap.Round);
      p.setStrokeJoin(CK.StrokeJoin.Round);
    }
    if (blur) p.setMaskFilter(CK.MaskFilter.MakeBlur(CK.BlurStyle.Normal, blur, true));
    if (add) p.setBlendMode(CK.BlendMode.Plus);
    return p;
  };
  const svg = (d) => CK.Path.MakeFromSVGString(d);
  const linear = (from, to, stops, at) =>
    CK.Shader.MakeLinearGradient(from, to, stops.map((s) => color(s)), at ?? null, CK.TileMode.Clamp);
  /** A point on a circle around the photo. Angle 0 is the top, going clockwise, 1 is all the way around. */
  const at = (angle, radius) => [C + Math.sin(angle * TAU) * radius * PHOTO, C - Math.cos(angle * TAU) * radius * PHOTO];
  const ring = (radius, options) => canvas.drawCircle(C, C, radius * PHOTO, paint(options));
  const hexagon = (x, y, r, turn = 0) => {
    let d = '';
    for (let i = 0; i < 6; i++) {
      const a = turn + (i / 6) * TAU;
      d += `${i ? 'L' : 'M'}${x + Math.cos(a) * r} ${y + Math.sin(a) * r}`;
    }
    return svg(`${d}Z`);
  };
  /** A four-pointed glint. */
  const glint = (x, y, r, a, tint = '#FFFFFF') => {
    if (a <= 0.01) return;
    const n = r * 0.13;
    canvas.drawCircle(x, y, r * 0.5, paint({ fill: tint, a: a * 0.35, blur: r * 0.35, add: true }));
    canvas.drawPath(
      svg(`M${x} ${y - r}L${x + n} ${y - n}L${x + r} ${y}L${x + n} ${y + n}L${x} ${y + r}L${x - n} ${y + n}L${x - r} ${y}L${x - n} ${y - n}Z`),
      paint({ fill: tint, a }),
    );
  };
  return { CK, canvas, color, paint, svg, linear, at, ring, hexagon, glint };
}

// ------------------------------------------------------------------- frames --

/** Northern lights: a bright rim with curtains of light waving out of it. */
const AURORA = `${SKSL_HEAD}
float3 hue(float x) {
  x = fract(x) * 4.0;
  float3 mint = float3(0.42, 0.95, 0.78), sky = float3(0.36, 0.78, 1.0), dusk = float3(0.56, 0.46, 1.0), blush = float3(1.0, 0.53, 0.72);
  if (x < 1.0) return mix(mint, sky, smoothstep(0.0, 1.0, x));
  if (x < 2.0) return mix(sky, dusk, smoothstep(0.0, 1.0, x - 1.0));
  if (x < 3.0) return mix(dusk, blush, smoothstep(0.0, 1.0, x - 2.0));
  return mix(blush, mint, smoothstep(0.0, 1.0, x - 3.0));
}
half4 main(float2 p) {
  float2 q = (p - 144.0) / 96.0;
  float r = length(q), a = around(q);
  float3 c = hue(a + t);
  // How far the curtain reaches here.
  float reach = 0.13 + 0.42 * pow(fbm(float2(a * 8.0 + t * 2.0, t * 3.0), float2(8.0, 3.0)), 1.3) * 1.5;
  float rays = 0.55 + 0.45 * noise(float2(a * 64.0 - t * 8.0, t * 6.0), float2(64.0, 6.0));
  float out1 = max(r - 1.0, 0.0) / reach;
  float curtain = exp(-out1 * 1.9) * rays * smoothstep(0.96, 1.0, r) * (1.0 - smoothstep(1.32, 1.48, r));
  float rim = smoothstep(0.965, 0.985, r) * (1.0 - smoothstep(1.035, 1.055, r));
  half4 glow = light(mix(c, float3(1.0), 0.08), curtain * 1.1);
  return over(light(mix(c, float3(1.0), 0.28 + 0.3 * noise(float2(a * 12.0 - t * 4.0, 0.5), float2(12.0, 1.0))), rim), glow);
}`;

/** Map tiles around the photo that get captured one after the other. */
function conquest({ canvas, paint, at, ring, hexagon, glint }, t) {
  const TILES = 16;
  const palette = ['#7BDFC2', '#6FD6E3', '#8FA8FF', '#6FD6E3'];
  ring(1.0, { fill: '#10151B', stroke: 7 });
  ring(1.0, { fill: '#6FD6E3', a: 0.55, stroke: 2.4 });
  for (let i = 0; i < TILES; i++) {
    const place = i / TILES;
    const [x, y] = at(place, 1.205);
    // Two waves run around, half a circle apart. `since` is how long ago one passed, 0 to 1.
    const since = mod1(t * 2 - place * 2) ;
    const pop = Math.exp(-since * 9) ;
    const lit = Math.exp(-since * 2.1);
    const rise = 1 + 0.2 * pop;
    const turn = place * TAU + Math.PI / 6;
    const tint = palette[i % palette.length];
    if (lit > 0.25) canvas.drawPath(hexagon(x, y, 17 * rise, turn), paint({ fill: tint, a: lit * 0.6, blur: 7, add: true }));
    canvas.drawPath(hexagon(x, y, 15.5 * rise, turn), paint({ fill: '#141A21', a: 0.92 }));
    canvas.drawPath(hexagon(x, y, 15.5 * rise, turn), paint({ fill: tint, a: 0.16 + 0.84 * lit }));
    canvas.drawPath(hexagon(x, y, 14.6 * rise, turn), paint({ fill: '#FFFFFF', a: 0.18 + 0.75 * pop, stroke: 1.8 }));
    if (pop > 0.25) glint(x, y, 15 * pop, pop);
  }
}

/** A winner's wreath with light running over the leaves. */
function victory({ canvas, paint, svg, linear, at, ring, glint }, t) {
  const LEAVES = 11;
  ring(1.0, { fill: '#5B3B0C', stroke: 6 });
  ring(1.0, { fill: '#F2C65A', stroke: 3 });
  const leaf = (x, y, angle, length, shine) => {
    canvas.save();
    canvas.translate(x, y);
    canvas.rotate(angle, 0, 0);
    const w = length * 0.3;
    const d = `M0 0C${-w} ${-length * 0.35} ${-w * 0.8} ${-length * 0.75} 0 ${-length}C${w * 0.8} ${-length * 0.75} ${w} ${-length * 0.35} 0 0Z`;
    canvas.drawPath(svg(d), paint({ fill: '#3A2404', a: 0.75, stroke: 3 }));
    canvas.drawPath(svg(d), paint({ shader: linear([-w, 0], [w, 0], ['#FFE9A3', '#F3BE48', '#B9791B']) }));
    canvas.drawPath(svg(`M0 ${-length * 0.08}L0 ${-length * 0.86}`), paint({ fill: '#8A5710', a: 0.8, stroke: 1.2 }));
    if (shine > 0.02) canvas.drawPath(svg(d), paint({ fill: '#FFFFFF', a: shine * 0.85 }));
    canvas.restore();
  };
  // The gleam climbs both branches together, then waits a moment.
  const gleam = t * 1.7 - 0.2;
  for (const side of [-1, 1]) {
    for (let i = 0; i < LEAVES; i++) {
      const up = i / (LEAVES - 1);
      const angle = side * (0.475 - up * 0.36);
      const shine = Math.exp(-Math.pow((up - gleam) * 6, 2));
      const sway = Math.sin((t + up * 0.5) * TAU) * 2.2;
      const length = 31 - 9 * Math.pow(Math.abs(up - 0.42) * 1.5, 1.6);
      const tangent = angle * 360 - side * 90;
      const [x, y] = at(angle, 1.09);
      leaf(x, y, tangent + side * (48 + sway), length, shine);
      const [ix, iy] = at(angle - side * 0.012, 1.05);
      leaf(ix, iy, tangent + side * (10 + sway), length * 0.72, shine);
    }
    const [tx, ty] = at(side * 0.1, 1.12);
    leaf(tx, ty, side * 36 - side * 78, 21, Math.exp(-Math.pow((1.08 - gleam) * 6, 2)));
  }
  // The knot at the bottom.
  const [kx, ky] = at(0.5, 1.1);
  canvas.drawCircle(kx, ky, 9.5, paint({ fill: '#3A2404', a: 0.9 }));
  canvas.drawCircle(kx, ky, 8, paint({ shader: linear([kx - 8, ky - 8], [kx + 8, ky + 8], ['#FFF0BD', '#F3BE48', '#A86A14']) }));
  for (const [angle, radius, delay, size] of [[0.27, 1.34, 0.45, 13], [-0.33, 1.32, 0.1, 10], [0.1, 1.27, 0.75, 9], [-0.13, 1.3, 0.9, 12]]) {
    const [x, y] = at(angle, radius);
    glint(x, y, size, smooth(0.14, 0, gap(t, delay)), '#FFF3C9');
  }
}

/** A heartbeat running around the photo. */
function heartbeat({ canvas, paint, svg, at, ring }, t) {
  const beat = (d) => {
    // One heartbeat over d from 0 to 1: small bump, sharp spike, small bump.
    const bump = (m, w, h) => h * Math.exp(-Math.pow((d - m) / w, 2));
    return bump(0.2, 0.05, 0.05) - bump(0.4, 0.025, 0.07) + bump(0.47, 0.028, 0.3) - bump(0.55, 0.03, 0.12) + bump(0.75, 0.06, 0.07);
  };
  const STEPS = 720;
  const TAIL = 0.62;
  ring(1.0, { fill: '#1A0B10', stroke: 7 });
  ring(1.0, { fill: '#FF5C7A', a: 0.35, stroke: 2.5 });
  const heads = [t, t + 0.5];
  for (const head of heads) {
    const points = [];
    for (let i = 0; i <= STEPS * 0.46; i++) {
      const back = i / STEPS;
      const angle = head - back;
      // Four beats stand still around the circle, the light runs through them.
      const [x, y] = at(angle, 1.13 + beat(mod1(angle * 4)) * 1.0);
      points.push([x, y, Math.pow(clamp01(1 - back / (TAIL * 0.72)), 1.8)]);
    }
    const CHUNK = 6;
    for (const [width, alpha, blur, tint] of [[9, 0.5, 6, '#FF3D67'], [4.2, 1, 0, '#FF5C7A'], [1.8, 0.9, 0, '#FFE3E8']]) {
      for (let i = 0; i + CHUNK < points.length; i += CHUNK) {
        const a = points[i][2] * alpha;
        if (a < 0.02) continue;
        let d = '';
        for (let k = 0; k <= CHUNK; k++) d += `${k ? 'L' : 'M'}${points[i + k][0]} ${points[i + k][1]}`;
        const p = paint({ fill: tint, a, stroke: width, blur: blur || undefined, add: blur > 0 });
        p.setStrokeCap(blur ? 1 : 0);
        canvas.drawPath(svg(d), p);
      }
    }
    const [hx, hy] = points[0];
    canvas.drawCircle(hx, hy, 9, paint({ fill: '#FF8CA1', a: 0.8, blur: 6, add: true }));
    canvas.drawCircle(hx, hy, 4.2, paint({ fill: '#FFFFFF' }));
  }
}

/** Fire all around, taller at the top because flames rise. */
const WILDFIRE = `${SKSL_HEAD}
half4 main(float2 p) {
  float2 q = (p - 144.0) / 96.0;
  float r = length(q), a = around(q);
  float up = 0.5 - 0.5 * cos(a * TAU);
  float tall = mix(0.17, 0.44, pow(up, 1.4));
  float h = (r - 0.985) / tall;
  // The noise slides outwards: six cells per loop.
  float lick = fbm(float2(a * 14.0 + 0.6 * sin(a * TAU * 2.0), h * 1.5 - t * 6.0), float2(14.0, 6.0));
  float fine = fbm(float2(a * 30.0, h * 2.4 - t * 12.0), float2(30.0, 12.0));
  float heat = 1.18 - h * 1.25 + (lick - 0.47) * 2.1 + (fine - 0.47) * 0.7;
  heat *= smoothstep(-0.12, 0.02, h);
  float body = smoothstep(0.32, 0.56, heat) * (1.0 - smoothstep(1.38, 1.49, r));
  float3 c = mix(float3(0.72, 0.08, 0.02), float3(1.0, 0.36, 0.04), smoothstep(0.35, 0.7, heat));
  c = mix(c, float3(1.0, 0.74, 0.18), smoothstep(0.7, 1.05, heat));
  c = mix(c, float3(1.0, 0.97, 0.78), smoothstep(1.05, 1.45, heat));
  float glow = exp(-max(r - 1.0, 0.0) * 7.0) * smoothstep(0.93, 1.0, r) * 0.55 * (1.0 - smoothstep(1.3, 1.48, r));
  return over(light(c, body), light(float3(1.0, 0.3, 0.04), glow));
}`;

function embers({ canvas, paint }, t) {
  const random = randomFrom(11);
  for (let i = 0; i < 18; i++) {
    const side = random() * 2 - 1;
    const life = mod1(t + random());
    const x = C + side * PHOTO * 1.12 + Math.sin((life * 2 + random()) * TAU) * 5;
    const from = C - Math.sqrt(Math.max(0, 1 - side * side)) * PHOTO * 0.95 + 14;
    const y = from - life * (42 + random() * 26);
    const a = smooth(0, 0.15, life) * smooth(1, 0.45, life);
    const size = 1.3 + random() * 1.6;
    canvas.drawCircle(x, y, size * 2.6, paint({ fill: '#FF7A1A', a: a * 0.6, blur: 3, add: true }));
    canvas.drawCircle(x, y, size, paint({ fill: '#FFE08A', a }));
  }
}

/** Ice growing out of the rim, with light wandering through it and a little snow. */
function frost({ canvas, paint, svg, linear, at, ring, glint }, t) {
  const random = randomFrom(5);
  ring(1.03, { fill: '#8FDCFF', a: 0.4, stroke: 10, blur: 7, add: true });
  const SHARDS = 46;
  const shards = [];
  for (let i = 0; i < SHARDS; i++) {
    const place = (i + (random() - 0.5) * 0.7) / SHARDS;
    // Longer at the bottom left and the top right, like ice that grew from two sides.
    const thick = 0.35 + 0.65 * Math.pow(wave(place * 2 + 0.02), 1.4);
    shards.push({ place, length: (0.1 + random() * 0.3) * thick + 0.05, width: 5 + random() * 6, lean: (random() - 0.5) * 34, phase: random() });
  }
  shards.sort((a, b) => b.length - a.length);
  for (const { place, length, width, lean, phase } of shards) {
    const [x, y] = at(place, 0.985);
    const l = length * PHOTO;
    const shine = Math.exp(-Math.pow(gap(t, place) * 9, 2)) + Math.exp(-Math.pow(gap(t + 0.5, place) * 9, 2)) + 0.18 * wave(t + phase);
    canvas.save();
    canvas.translate(x, y);
    canvas.rotate(place * 360 + lean, 0, 0);
    const w = width / 2;
    const tip = `L0 ${-l}L`;
    canvas.drawPath(svg(`M${-w} 4L${-w * 0.9} ${-l * 0.55}${tip}${w * 0.9} ${-l * 0.55}L${w} 4Z`), paint({ fill: '#0E3A5C', a: 0.55, stroke: 2.4 }));
    canvas.drawPath(svg(`M${-w} 4L${-w * 0.9} ${-l * 0.55}L0 ${-l}L0 4Z`), paint({ shader: linear([0, 4], [0, -l], ['#3FA9E0', '#A9E6FF', '#F4FDFF']), a: 0.96 }));
    canvas.drawPath(svg(`M${w} 4L${w * 0.9} ${-l * 0.55}L0 ${-l}L0 4Z`), paint({ shader: linear([0, 4], [0, -l], ['#1F78B8', '#6CC5F0', '#C9F1FF']), a: 0.96 }));
    if (shine > 0.03) canvas.drawPath(svg(`M${-w} 4L${-w * 0.9} ${-l * 0.55}${tip}${w * 0.9} ${-l * 0.55}L${w} 4Z`), paint({ fill: '#FFFFFF', a: clamp01(shine * 0.75) }));
    canvas.restore();
  }
  ring(0.995, { fill: '#C9F1FF', stroke: 5 });
  ring(0.995, { fill: '#FFFFFF', a: 0.75, stroke: 1.6 });
  for (let i = 0; i < 13; i++) {
    const x0 = random();
    const life = mod1(t + random());
    const x = 20 + x0 * (SIZE - 40) + Math.sin((life + x0) * TAU) * 7;
    const y = 10 + life * (SIZE - 20);
    const size = 1.4 + random() * 1.9;
    const a = smooth(0, 0.12, life) * smooth(1, 0.86, life);
    // Snow in front of the face would be in the way.
    const clear = smooth(0.78, 1.0, Math.hypot(x - C, y - C) / PHOTO);
    canvas.drawCircle(x, y, size, paint({ fill: '#FFFFFF', a: a * clear * 0.95 }));
  }
  for (const [angle, radius, delay, size] of [[0.12, 1.33, 0.2, 13], [0.62, 1.32, 0.7, 14], [0.86, 1.2, 0.45, 9], [0.36, 1.2, 0.95, 9]]) {
    const [x, y] = at(angle, radius);
    glint(x, y, size, smooth(0.13, 0, gap(t, delay)));
  }
}

/** A charged rim with lightning jumping along it. */
const THUNDER = `${SKSL_HEAD}
half4 main(float2 p) {
  float2 q = (p - 144.0) / 96.0;
  float r = length(q), a = around(q);
  float cloud = fbm(float2(a * 9.0 + t, r * 5.0 - t * 5.0), float2(9.0, 5.0));
  float aura = exp(-max(r - 1.0, 0.0) * 6.5) * smoothstep(0.94, 1.0, r) * (0.35 + 0.95 * cloud) * (1.0 - smoothstep(1.3, 1.47, r));
  float rim = smoothstep(0.965, 0.985, r) * (1.0 - smoothstep(1.03, 1.05, r));
  half4 under = light(mix(float3(0.32, 0.16, 0.95), float3(0.62, 0.42, 1.0), cloud), aura);
  return over(light(mix(float3(0.42, 0.3, 1.0), float3(0.8, 0.75, 1.0), noise(float2(a * 20.0 - t * 10.0, 0.5), float2(20.0, 1.0))), rim), under);
}`;

function bolts({ canvas, paint, svg, at }, t) {
  // [when it strikes, where it starts, how far around it reaches]
  const strikes = [
    [0.02, 0.06, 0.2], [0.1, 0.62, 0.2], [0.19, 0.3, -0.2], [0.28, 0.74, 0.24], [0.37, 0.4, 0.2], [0.47, 0.84, 0.22],
    [0.56, 0.14, 0.26], [0.66, 0.68, -0.22], [0.75, 0.96, 0.18], [0.84, 0.5, 0.22], [0.93, 0.32, -0.2],
  ];
  strikes.forEach(([start, from, span], index) => {
    const age = mod1(t - start);
    if (age > 0.17) return;
    // On, almost off, on again, gone.
    const strength = age < 0.05 ? 1 : age < 0.075 ? 0.25 : Math.max(0, 1 - (age - 0.075) / 0.095);
    const random = randomFrom(100 + index * 17 + (age < 0.075 ? 0 : 7));
    const STEPS = 13;
    const main = [];
    for (let i = 0; i <= STEPS; i++) {
      const k = i / STEPS;
      const jump = i === 0 || i === STEPS ? 0 : (random() - 0.35) * 0.17;
      main.push(at(from + span * k, 1.03 + 0.17 * Math.sin(k * Math.PI) + jump));
    }
    const line = (points) => points.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join('');
    const branches = [4, 8].map((i) => {
      const k = i / STEPS;
      const angle = from + span * k;
      return [main[i], at(angle + span * 0.07, 1.27 + random() * 0.05), at(angle + span * 0.1, 1.38 + random() * 0.06)];
    });
    for (const [width, a, blur, tint] of [[13, 0.55, 8, '#6A4BFF'], [5.5, 0.9, 1.6, '#A48BFF'], [2.6, 1, 0, '#FFFFFF']]) {
      canvas.drawPath(svg(line(main)), paint({ fill: tint, a: a * strength, stroke: width, blur: blur || undefined, add: blur > 2 }));
      for (const branch of branches) {
        canvas.drawPath(svg(line(branch)), paint({ fill: tint, a: a * strength * 0.85, stroke: width * 0.6, blur: blur || undefined, add: blur > 2 }));
      }
    }
    for (const [x, y] of [main[0], main[STEPS]]) {
      canvas.drawCircle(x, y, 8, paint({ fill: '#C9BCFF', a: strength * 0.9, blur: 5, add: true }));
      canvas.drawCircle(x, y, 3, paint({ fill: '#FFFFFF', a: strength }));
    }
  });
}

// On the left, because names stand to the right of the photo.
const CROWN = -0.085;
/** A crown worn at an angle, over a gold rim. */
function royal({ CK, canvas, paint, svg, linear, at, ring, glint, color }, t) {
  ring(1.05, { fill: '#FFC94D', a: 0.35, stroke: 12, blur: 8, add: true });
  ring(1.015, { fill: '#4A2C05', stroke: 11 });
  const sweep = CK.Shader.MakeSweepGradient(
    C, C, ['#FFF2C2', '#E9A62E', '#9C5F10', '#F6C955', '#FFF7DA', '#D8911F', '#8F540C', '#F3BE48', '#FFF2C2'].map((s) => color(s)), null,
    CK.TileMode.Clamp, CK.Matrix.rotated(t * TAU, C, C),
  );
  ring(1.015, { shader: sweep, stroke: 7.5 });
  // Studs in the rim. The ones under the crown aren't drawn.
  for (let i = 0; i < 12; i++) {
    const angle = i / 12 + 1 / 24 + CROWN;
    if (gap(angle, CROWN) < 0.12) continue;
    const [x, y] = at(angle, 1.015);
    const lit = Math.exp(-Math.pow(gap(t, i / 12) * 8, 2));
    canvas.drawCircle(x, y, 5.6, paint({ fill: '#4A2C05' }));
    canvas.drawCircle(x, y, 4.3, paint({ fill: i % 2 ? '#E8476A' : '#4FC3F0' }));
    canvas.drawCircle(x - 1.2, y - 1.3, 1.5, paint({ fill: '#FFFFFF', a: 0.6 + 0.4 * lit }));
    if (lit > 0.1) glint(x, y, 11 * lit, lit);
  }

  const [cx, cy] = at(CROWN, 0.96);
  canvas.save();
  canvas.translate(cx, cy - 2 - 2.5 * Math.sin(t * TAU));
  canvas.rotate(CROWN * 360 + 1.6 * Math.sin((t + 0.2) * TAU), 0, 0);
  const crown = 'M-40 6L-45 -30Q-36 -20 -28 -18Q-20 -26 -15.5 -42Q-9 -28 0 -18Q9 -28 15.5 -42Q20 -26 28 -18Q36 -20 45 -30L40 6Q0 15 -40 6Z';
  canvas.drawPath(svg(crown), paint({ fill: '#000000', a: 0.45, blur: 6 }));
  canvas.drawPath(svg(crown), paint({ fill: '#4A2C05', stroke: 5.5 }));
  canvas.drawPath(svg(crown), paint({ shader: linear([0, -42], [0, 12], ['#FFF0B8', '#F9CC55', '#DB9421', '#A9670F'], [0, 0.35, 0.75, 1]) }));
  // Light sliding over the metal.
  canvas.save();
  canvas.clipPath(svg(crown), CK.ClipOp.Intersect, true);
  const slide = -90 + 260 * t;
  canvas.drawPath(svg(`M${slide} -50L${slide + 16} -50L${slide - 8} 20L${slide - 24} 20Z`), paint({ fill: '#FFFFFF', a: 0.75, blur: 3 }));
  canvas.restore();
  // The band.
  canvas.drawPath(svg('M-39 -4Q0 6 39 -4L40 6Q0 16 -40 6Z'), paint({ fill: '#4A2C05', stroke: 2.6 }));
  canvas.drawPath(svg('M-39 -4Q0 6 39 -4L40 6Q0 16 -40 6Z'), paint({ shader: linear([-40, 0], [40, 0], ['#C27C17', '#FFE08A', '#E3A02C', '#FFEDB5', '#B56F13']) }));
  for (const [x, y, r, tint] of [[-24, 5, 4, '#4FC3F0'], [0, 6.5, 5.4, '#E8476A'], [24, 5, 4, '#4FC3F0']]) {
    canvas.drawCircle(x, y, r + 1.4, paint({ fill: '#4A2C05' }));
    canvas.drawCircle(x, y, r, paint({ fill: tint }));
    canvas.drawCircle(x - r * 0.3, y - r * 0.35, r * 0.36, paint({ fill: '#FFFFFF', a: 0.9 }));
  }
  for (const [x, y] of [[-45, -32], [-15.5, -44], [15.5, -44], [45, -32]]) {
    canvas.drawCircle(x, y, 6, paint({ fill: '#4A2C05' }));
    canvas.drawCircle(x, y, 4.5, paint({ shader: linear([x - 4, y - 4], [x + 4, y + 4], ['#FFFFFF', '#FFD873', '#C98818']) }));
  }
  canvas.restore();
  for (const [angle, radius, delay, size] of [[0.02, 1.3, 0.15, 12], [0.8, 1.36, 0.55, 14], [0.28, 1.2, 0.35, 11], [0.55, 1.2, 0.8, 11]]) {
    const [x, y] = at(angle, radius);
    glint(x, y, size, smooth(0.13, 0, gap(t, delay)), '#FFF6D6');
  }
}

/** `still` is the moment shown where the frame doesn't move. */
const FRAMES = {
  aurora: { count: 52, ms: 60, still: 0.1, shader: AURORA },
  conquest: { count: 52, ms: 60, still: 0.3, draw: conquest },
  victory: { count: 52, ms: 55, still: 0.42, draw: victory },
  heartbeat: { count: 52, ms: 46, still: 0.12, draw: heartbeat },
  wildfire: { count: 44, ms: 45, still: 0.2, shader: WILDFIRE, draw: embers },
  frost: { count: 56, ms: 60, still: 0.2, draw: frost },
  thunder: { count: 52, ms: 46, still: 0.48, shader: THUNDER, draw: bolts },
  royal: { count: 52, ms: 60, still: 0.33, draw: royal },
};

// ----------------------------------------------------------------- rendering --

function prepare(CK) {
  const surface = CK.MakeSurface(PIXELS, PIXELS);
  const canvas = surface.getCanvas();
  canvas.scale(PIXELS / SIZE, PIXELS / SIZE);
  const tools = toolsFor(CK, canvas);
  const effects = {};
  const info = { width: PIXELS, height: PIXELS, alphaType: CK.AlphaType.Unpremul, colorType: CK.ColorType.RGBA_8888, colorSpace: CK.ColorSpace.SRGB };
  /** The pixels of one moment of a frame. */
  return (slug, t) => {
    const { shader, draw } = FRAMES[slug];
    canvas.clear(CK.TRANSPARENT);
    if (shader) {
      effects[slug] ??= CK.RuntimeEffect.Make(shader, (message) => {
        throw new Error(`${slug}: ${message}`);
      });
      const p = new CK.Paint();
      p.setShader(effects[slug].makeShader([t]));
      canvas.drawPaint(p);
    }
    draw?.(tools, t);
    surface.flush();
    return Buffer.from(surface.makeImageSnapshot().readPixels(0, 0, info));
  };
}

async function build(slugs) {
  const sharp = require('sharp');
  const CK = await CanvasKitInit({ locateFile: (file) => path.join(ROOT, 'node_modules/canvaskit-wasm/bin', file) });
  const render = prepare(CK);
  fs.mkdirSync(OUTPUT, { recursive: true });
  for (const slug of slugs) {
    const { count, ms, still } = FRAMES[slug];
    const frames = Buffer.concat(Array.from({ length: count }, (_, i) => render(slug, i / count)));
    const file = path.join(OUTPUT, `${slug}.webp`);
    await sharp(frames, { raw: { width: PIXELS, height: PIXELS * count, channels: 4, pageHeight: PIXELS } })
      .webp({ quality: 50, alphaQuality: 100, effort: 4, loop: 0, delay: Array(count).fill(ms) })
      .toFile(file);
    const stillFile = path.join(OUTPUT, `${slug}-still.webp`);
    await sharp(render(slug, still), { raw: { width: PIXELS, height: PIXELS, channels: 4 } }).webp({ quality: 86, effort: 6 }).toFile(stillFile);
    console.log(slug, `${Math.round(fs.statSync(file).size / 1024)} KB, still ${Math.round(fs.statSync(stillFile).size / 1024)} KB`);
  }
}

module.exports = { CanvasKitInit, FRAMES, PHOTO, PIXELS, ROOT, SIZE, prepare };

if (require.main === module) {
  const chosen = process.argv.slice(2);
  build(chosen.length > 0 ? chosen : Object.keys(FRAMES));
}
