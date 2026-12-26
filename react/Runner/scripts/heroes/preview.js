// Usage: node preview.js out.png slugs tiers cell [heroesPerRow]
const fs = require('fs');
const { PNG } = require(process.cwd() + '/node_modules/pngjs');
const { SIZE } = require('./engine');
const heroes = { ...require('./people').people, ...require('./creatures').creatures };
const [, , out, which, tierList, zoomArg, wrapArg] = process.argv;
const slugs = which === 'all' ? Object.keys(heroes) : which.split(',');
const tiers = tierList.split(',').map(Number);
const zoom = +zoomArg, wrap = +(wrapArg || 1);
const W0 = 116, H0 = 92;
const W = W0 * tiers.length * wrap * zoom, H = H0 * Math.ceil(slugs.length / wrap) * zoom;
const png = new PNG({ width: W, height: H });
for (let i = 0; i < W * H; i++) png.data.set([34, 34, 42, 255], i * 4);
let max = [999, 0, 999];
slugs.forEach((slug, i) => tiers.forEach((t, j) => {
  const px = heroes[slug](t, (t - 1) / 14).render();
  const ox = ((i % wrap) * tiers.length + j) * W0, oy = Math.floor(i / wrap) * H0;
  px.forEach((c, k) => { if (!c) return; const x = (k % SIZE) - SIZE / 2 + W0 / 2, y = Math.floor(k / SIZE) - (SIZE - 12) + H0 - 4;
    max = [Math.min(max[0], k % SIZE), Math.max(max[1], k % SIZE), Math.min(max[2], Math.floor(k / SIZE))];
    if (x < 0 || x >= W0 || y < 0 || y >= H0) return;
    for (let a = 0; a < zoom; a++) for (let b = 0; b < zoom; b++) png.data.set([...c, 255], (((oy + y) * zoom + a) * W + (ox + x) * zoom + b) * 4); });
}));
fs.writeFileSync(out, PNG.sync.write(png)); console.log('reach', max);
