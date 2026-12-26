/**
 * The part of the Map tab's page that shows who is running now: their tiles fill
 * in one after another, with their photo on the newest one.
 */
import type { MapMessage } from '@/components/map/map-page-view';
import { AuroraColors } from '@/constants/theme';
import type { LiveRun } from '@/services/liveTiles';

/** The runs on the map, or null to take them off. */
export const toLiveMessage = (runs: LiveRun[] | null): MapMessage => ({
  type: 'live',
  runs:
    runs?.map(({ userId, name, avatarUrl, color, tiles }) => ({
      id: userId,
      name,
      photo: avatarUrl,
      colour: color || AuroraColors.textFaint,
      tiles,
    })) ?? null,
});

export const LIVE_SCRIPT = `
var LIVE_FILL_MS = 650;  // one tile filling in
var LIVE_STEP_MS = 900;  // from one tile to the next
var LIVE_CATCH_UP = 12;  // how many of the tiles from before are played again at first
var isLiveStill = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
var live = {};           // runner's id -> { colour, seen, shown: [{ c, r, at }], waiting, nextAt, marker, from, to }
var liveFrame = null;

function middleOf(c, r){
  return L.CRS.EPSG3857.unproject(L.point(1.5 * c * TILE_SIZE_M, SQRT3 * (r + c / 2) * TILE_SIZE_M));
}

/** 0 when a tile starts to fill in, 1 once it's done. */
function filled(tile, now){
  var part = Math.max(0, Math.min(1, (now - tile.at) / LIVE_FILL_MS));
  return 1 - Math.pow(1 - part, 3);
}

function paintLive(pen, min, max, m){
  var now = performance.now();
  for (var id in live) {
    var run = live[id];
    pen.fillStyle = pen.strokeStyle = run.colour;
    run.shown.forEach(function(tile, i){
      var x = m.x(tile.c), y = m.y(tile.c, tile.r);
      if (x < min.x - 2 * m.r || x > max.x + 2 * m.r || y < min.y - 2 * m.r || y > max.y + 2 * m.r) return;
      var part = filled(tile, now), age = run.shown.length - 1 - i;
      pen.beginPath();
      trace(pen, x, y, m.r * (0.25 + 0.75 * part));
      // The newest tiles are the brightest, which shows the way they run.
      pen.globalAlpha = part * Math.max(0.5, 0.9 - 0.05 * age);
      pen.fill();
      pen.globalAlpha = part;
      pen.lineWidth = m.r < 5 ? 1 : 1.5;
      pen.stroke();
      if (part < 1) {
        pen.beginPath();
        trace(pen, x, y, m.r * (1 + 0.7 * part));
        pen.globalAlpha = 1 - part;
        pen.lineWidth = 3;
        pen.stroke();
      }
    });
  }
  pen.globalAlpha = 1;
}
var liveLayer = canvasLayer(paintLive).addTo(map);

function buildRunner(run){
  var holder = document.createElement('div'), photo = document.createElement('div'), name = document.createElement('div');
  holder.className = 'runner';
  photo.className = 'runner-photo';
  photo.style.borderColor = photo.style.color = run.colour;
  photo.textContent = run.name.charAt(0).toUpperCase();
  if (run.photo) {
    var picture = document.createElement('img');
    picture.onerror = function(){ photo.removeChild(picture); };
    picture.src = run.photo;
    photo.appendChild(picture);
  }
  name.className = 'runner-name';
  name.textContent = run.name; // people choose their own names, so never as HTML
  holder.appendChild(photo);
  holder.appendChild(name);
  return holder;
}

function showNext(run, now){
  var tile = run.waiting.shift(), to = middleOf(tile[0], tile[1]);
  run.shown.push({ c: tile[0], r: tile[1], at: now });
  run.from = run.marker ? run.marker.getLatLng() : to;
  run.to = to;
  if (run.marker) return;
  run.marker = L.marker(to, { zIndexOffset: 500, icon: L.divIcon({ className: 'runner-holder', iconSize: [0, 0], html: buildRunner(run) }) }).addTo(map);
  run.marker.on('click', function(){ post({ type: 'runner', id: run.id }); });
}

function stepLive(){
  liveFrame = null;
  var now = performance.now(), isMoving = false;
  for (var id in live) {
    var run = live[id];
    if (run.waiting.length > 0 && now >= run.nextAt) {
      showNext(run, now);
      // Faster when there is a lot to catch up on, so it never falls further behind.
      run.nextAt = now + (run.waiting.length > 3 ? 140 : LIVE_STEP_MS);
    }
    var newest = run.shown[run.shown.length - 1];
    if (newest && run.marker && run.from !== run.to) {
      var part = filled(newest, now);
      run.marker.setLatLng(part === 1 ? run.to : [run.from.lat + (run.to.lat - run.from.lat) * part, run.from.lng + (run.to.lng - run.from.lng) * part]);
      if (part === 1) run.from = run.to;
    }
    if (run.waiting.length > 0 || (newest && now - newest.at < LIVE_FILL_MS)) isMoving = true;
  }
  liveLayer.repaint();
  if (isMoving) liveFrame = requestAnimationFrame(stepLive);
}

on('live', function(d){
  var runs = d.runs || [], now = performance.now(), isThere = {};
  runs.forEach(function(sent){
    isThere[sent.id] = true;
    var run = live[sent.id], isStart = sent.tiles[0].join();
    // The first tile only changes when they started another run.
    if (run && run.start !== isStart) { removeRun(sent.id); run = null; }
    if (!run) run = live[sent.id] = { id: sent.id, name: sent.name, photo: sent.photo, colour: sent.colour, start: isStart, seen: {}, shown: [], waiting: [], nextAt: 0, marker: null };
    var isFirst = run.shown.length === 0;
    sent.tiles.forEach(function(tile){
      var key = keyOf(tile[0], tile[1]);
      if (run.seen[key]) return;
      run.seen[key] = true;
      run.waiting.push(tile);
    });
    var atOnce = isLiveStill ? run.waiting.length : isFirst ? run.waiting.length - LIVE_CATCH_UP : 0;
    while (atOnce-- > 0) showNext(run, now - LIVE_FILL_MS);
  });
  for (var id in live) if (!isThere[id]) removeRun(id);
  if (!liveFrame) stepLive();
});

function removeRun(id){
  if (live[id].marker) map.removeLayer(live[id].marker);
  delete live[id];
}

on('findRunner', function(d){
  if (live[d.id] && live[d.id].to) map.setView(centreFor(live[d.id].to, 16), 16, { animate: false });
});
`;

export const LIVE_CSS = `
.runner-holder{width:0;height:0}
.runner{position:absolute;transform:translate(-50%,-19px);display:flex;flex-direction:column;align-items:center;gap:4px;cursor:pointer}
.runner-photo{position:relative;width:38px;height:38px;border-radius:50%;border:3px solid;background:#1e1e22;font:700 15px/32px sans-serif;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.6)}
.runner-photo img{position:absolute;inset:0;width:100%;height:100%;border-radius:50%;object-fit:cover}
.runner-photo::after{content:'';position:absolute;inset:-3px;border-radius:50%;border:2px solid currentColor;animation:runner-pulse 1.6s ease-out infinite}
.runner-name{white-space:nowrap;font:700 11px/18px sans-serif;color:#fff;padding:0 7px;border-radius:6px;background:rgba(18,18,21,.9)}
@keyframes runner-pulse{from{transform:scale(1);opacity:.9}to{transform:scale(1.8);opacity:0}}
@media (prefers-reduced-motion:reduce){.runner-photo::after{animation:none;opacity:0}}
`;
