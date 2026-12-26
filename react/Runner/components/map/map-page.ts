/**
 * The web page behind every live map in the app: a dark street map with the
 * taken tiles drawn on top.
 *
 * The page is built once. Everything after that travels as messages (see
 * map-page-view.tsx): changing the page itself would load it again, and with it
 * the whole map, on every GPS fix.
 */
import type { MapSpot } from '@/components/profile/map-spot';
import { HEAT_COLORS } from '@/constants/heat-colors';
import { HEX_SKIN_STOPS } from '@/constants/hex-skins';
import { AuroraColors } from '@/constants/theme';
import { HEX_SIZE_M } from '@/services/territoryService';
import { formatTimeLeft, formatTimeLeftShort, urgencyOf, type TileClock } from '@/services/tileClocks';

const GROUND = AuroraColors.mapGround;

/** The days on the tiles, or null to take them off. The page only knows how to draw them. */
export const toClocksMessage = (clocks: TileClock[] | null) => ({
  type: 'clocks',
  tiles:
    clocks?.map(([col, row, hours]) => [col, row, formatTimeLeftShort(hours), formatTimeLeft(hours), urgencyOf(hours)]) ?? null,
});

/**
 * Streets from OpenFreeMap (free, no key). Their dark style is almost black,
 * so its colours are lifted here until the streets are easy to see.
 */
export const STREET_MAP_SCRIPT = `
var STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
var CREDIT = '&copy; <a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

function recolour(style){
  style.layers = style.layers.filter(function(layer){
    return !(layer.type === 'symbol' && /oneway|boundary|water_name|motorway/.test(layer.id));
  });
  style.layers.forEach(function(layer){
    var id = layer.id, paint = layer.paint = layer.paint || {};
    if (layer.type === 'background') { paint['background-color'] = '${GROUND}'; return; }
    if (layer.type === 'fill') {
      if (/^water/.test(id)) paint['fill-color'] = '#1d3440';
      else if (/park|wood/.test(id)) { delete paint['fill-pattern']; paint['fill-color'] = '#1e2a24'; paint['fill-opacity'] = 1; }
      else if (/residential/.test(id)) { paint['fill-color'] = '#1e2124'; paint['fill-opacity'] = 1; }
      else if (/building/.test(id)) { paint['fill-color'] = '#24282b'; paint['fill-outline-color'] = '#2b3033'; }
      return;
    }
    if (layer.type === 'line') {
      if (/waterway/.test(id)) paint['line-color'] = '#1d3440';
      else if (/railway/.test(id)) paint['line-color'] = /dash/.test(id) ? '#121415' : '#23282a';
      else if (/highway_path/.test(id)) paint['line-color'] = '#363c41';
      else if (/highway_minor/.test(id)) paint['line-color'] = '#434a50';
      else if (/highway.*casing/.test(id)) paint['line-color'] = '#59626a';
      else if (/highway.*(inner|subtle)/.test(id)) paint['line-color'] = '#4d565d';
      return;
    }
    if (layer.type === 'symbol') {
      var isStreet = /highway_name/.test(id);
      paint['text-color'] = isStreet ? '#aeb6bc' : '#e3e7ea';
      paint['text-halo-color'] = isStreet ? '${GROUND}' : 'rgba(20,22,24,.95)';
    }
  });
  return style;
}

/** Plain picture tiles, turned dark with a filter, for when the drawn map can't load (no WebGL, weak signal). */
function addPictureMap(){
  document.body.classList.add('picture-map');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: CREDIT }).addTo(map);
}

function addStreetMap(){
  fetch(STYLE_URL)
    .then(function(answer){ return answer.json(); })
    .then(function(style){
      var streets = L.maplibreGL({ style: recolour(style), attribution: CREDIT }).addTo(map);
      // On its own the street map draws a frame later than the tiles, and they slide over each other while fingers zoom.
      map.on('zoom', function(){ if (!map._animatingZoom) streets.getMaplibreMap().redraw(); });
    })
    .catch(addPictureMap);
}
`;

/** Draws the tiles. One canvas for all of them stays fast with thousands on the screen. */
const TILES_SCRIPT = `
var TILE_SIZE_M = ${HEX_SIZE_M};
var WORLD_M = 2 * Math.PI * 6378137;
var SQRT3 = Math.sqrt(3);
var SKINS = ${JSON.stringify(HEX_SKIN_STOPS)};
// The tile on the other side of each edge. Edge i runs from corner i to corner i + 1, and corner 0 points east.
var ACROSS_EDGE = [[1,0],[0,1],[-1,1],[-1,0],[0,-1],[1,-1]];
var CORNERS = [0,1,2,3,4,5].map(function(i){ return [Math.cos(i * Math.PI / 3), -Math.sin(i * Math.PI / 3)]; });

var owners = [];
var tiles = {};       // 'col,row' -> { c, r, o: place in owners, l: level, b: bounty }
var heat = null;      // 'col,row' -> 0 to 1, while hot zones are on
var clocks = null;    // 'col,row' -> { short, long, urgency }, while the clock is on
var CLOCK_COLOURS = { soon: '${AuroraColors.warning}', now: '${AuroraColors.danger}' };
var picked = {};
var openTile = null;
var crossed = {};
var crossedColour = '#ffffff';
var onlyGroups = false;

var keyOf = function(c, r){ return c + ',' + r; };
var placeOf = function(key){ return key.split(',').map(Number); };
var GRID_FROM_R = 9; // the smallest tile, in points, that still gets the grid

/** Whose land a tile is, or null when it counts as empty. */
function ownerOf(tile){
  if (!tile) return null;
  var owner = owners[tile.o];
  return onlyGroups && !owner.group ? null : owner;
}

/** Turns tile places into points on the map's layer: at the zoom of this moment, or at the one a canvas was made for. */
function measure(zoom, pixelOrigin){
  var scale = 256 * Math.pow(2, zoom === undefined ? map.getZoom() : zoom);
  var origin = pixelOrigin || map.getPixelOrigin();
  return {
    r: TILE_SIZE_M / WORLD_M * scale,
    x: function(c){ return (1.5 * c * TILE_SIZE_M / WORLD_M + 0.5) * scale - origin.x; },
    y: function(c, r){ return (0.5 - SQRT3 * (r + c / 2) * TILE_SIZE_M / WORLD_M) * scale - origin.y; },
    col: function(x){ return ((x + origin.x) / scale - 0.5) * WORLD_M / (1.5 * TILE_SIZE_M); },
    row: function(y, c){ return (0.5 - (y + origin.y) / scale) * WORLD_M / (SQRT3 * TILE_SIZE_M) - c / 2; }
  };
}

function trace(path, x, y, r){
  path.moveTo(x + r, y);
  for (var i = 1; i < 6; i++) path.lineTo(x + CORNERS[i][0] * r, y + CORNERS[i][1] * r);
  path.closePath();
}

var HEAT = ${JSON.stringify(HEAT_COLORS)};
function heatColour(t){
  var at = Math.max(0, Math.min(1, t)) * (HEAT.length - 1), i = Math.min(HEAT.length - 2, Math.floor(at)), part = at - i;
  return 'rgb(' + HEAT[i].map(function(v, k){ return Math.round(v + (HEAT[i + 1][k] - v) * part); }).join(',') + ')';
}

var isZooming = false;
map.on('zoomstart', function(){ isZooming = true; });
map.on('zoomend', function(){ isZooming = false; });

/**
 * A canvas that moves and zooms with the map. While fingers zoom, the finished
 * drawing is only stretched, which is smooth with any number of tiles. So it must
 * be painted at the zoom the canvas was made for (_zoom), never at the map's own:
 * that would zoom it twice.
 */
function canvasLayer(paint){
  var Layer = L.Renderer.extend({
    options: { padding: 0.35 },
    _initContainer: function(){ this._container = document.createElement('canvas'); this._pen = this._container.getContext('2d'); },
    _destroyContainer: function(){ L.DomUtil.remove(this._container); delete this._container; },
    _updatePaths: function(){},
    _update: function(){
      if (this._map._animatingZoom && this._bounds) return;
      L.Renderer.prototype._update.call(this);
      var size = this._bounds.getSize(), ratio = this._ratio = Math.min(3, window.devicePixelRatio || 1);
      L.DomUtil.setPosition(this._container, this._bounds.min);
      this._pixelOrigin = this._map.getPixelOrigin();
      var width = Math.round(size.x * ratio), height = Math.round(size.y * ratio);
      // Setting the size makes a new canvas, also when it's the same size.
      if (this._container.width !== width || this._container.height !== height) {
        this._container.width = width;
        this._container.height = height;
        this._container.style.width = size.x + 'px';
        this._container.style.height = size.y + 'px';
      }
      this.repaint();
    },
    _onZoom: function(){
      if (this._isStretchedTooFar()) this._update();
      else L.Renderer.prototype._onZoom.call(this);
    },
    /** Blurry, or about to leave a side of the screen empty. */
    _isStretchedTooFar: function(){
      var stretch = this._map.getZoomScale(this._map.getZoom(), this._zoom), size = this._map.getSize();
      if (stretch > 2) return true;
      var middle = this._map.latLngToContainerPoint(this._center), reach = size.multiplyBy((0.5 + this.options.padding) * stretch);
      return middle.x - reach.x > 0 || middle.y - reach.y > 0 || middle.x + reach.x < size.x || middle.y + reach.y < size.y;
    },
    repaint: function(){
      if (!this._bounds || !this._container || this._map._animatingZoom) return;
      var min = this._bounds.min, max = this._bounds.max, ratio = this._ratio;
      this._pen.setTransform(ratio, 0, 0, ratio, -min.x * ratio, -min.y * ratio);
      this._pen.clearRect(min.x, min.y, max.x - min.x, max.y - min.y);
      paint(this._pen, min, max, measure(this._zoom, this._pixelOrigin));
    }
  });
  return new Layer();
}

function paintGrid(pen, m, min, max){
  pen.beginPath();
  for (var c = Math.floor(m.col(min.x)) - 1, lastCol = Math.ceil(m.col(max.x)) + 1; c <= lastCol; c++) {
    for (var r = Math.floor(m.row(max.y, c)) - 1, lastRow = Math.ceil(m.row(min.y, c)) + 1; r <= lastRow; r++) {
      // Three of the six edges. The neighbours draw the others.
      var x = m.x(c), y = m.y(c, r);
      pen.moveTo(x + m.r, y);
      for (var i = 1; i < 4; i++) pen.lineTo(x + CORNERS[i][0] * m.r, y + CORNERS[i][1] * m.r);
    }
  }
  pen.lineWidth = 1;
  pen.strokeStyle = 'rgba(255,255,255,.09)';
  pen.stroke();
}

function paintPill(pen, x, y, text){
  pen.font = '700 11px sans-serif';
  var half = pen.measureText(text).width / 2 + 7;
  pen.beginPath();
  pen.moveTo(x - half + 9, y - 9);
  pen.arcTo(x + half, y - 9, x + half, y + 9, 9);
  pen.arcTo(x + half, y + 9, x - half, y + 9, 9);
  pen.arcTo(x - half, y + 9, x - half, y - 9, 9);
  pen.arcTo(x - half, y - 9, x + half, y - 9, 9);
  pen.closePath();
  pen.fillStyle = '${AuroraColors.accentAmber}';
  pen.fill();
  pen.fillStyle = '#14100a';
  pen.fillText(text, x, y + 0.5);
}

/** How long a tile has left, and its level under it. */
function paintClock(pen, x, y, r, clock, level){
  var isBig = r >= 40;
  [
    [isBig ? clock.long : clock.short, isBig ? 15 : 12, y - Math.min(0.3 * r, 10), 700],
    [(isBig ? 'Level ' : 'Lv ') + level, isBig ? 12 : 10, y + Math.min(0.36 * r, 10), 600]
  ].forEach(function(line){
    pen.font = line[3] + ' ' + line[1] + 'px sans-serif';
    pen.lineWidth = 3;
    pen.lineJoin = 'round';
    pen.strokeStyle = 'rgba(0,0,0,.7)';
    pen.strokeText(line[0], x, line[2]);
    pen.fillStyle = '#ffffff';
    pen.fillText(line[0], x, line[2]);
  });
}

function paintChosen(pen, x, y, r, isPicked){
  pen.beginPath();
  trace(pen, x, y, r);
  if (isPicked) { pen.fillStyle = 'rgba(255,255,255,.28)'; pen.fill(); }
  pen.strokeStyle = '#ffffff';
  pen.lineWidth = 3;
  pen.stroke();
}

function paintTiles(pen, min, max, m){
  if (m.r >= GRID_FROM_R) paintGrid(pen, m, min, max);

  var borders = {}, shown = [];
  for (var key in tiles) {
    var tile = tiles[key], owner = ownerOf(tile);
    if (!owner) continue;
    var x = m.x(tile.c), y = m.y(tile.c, tile.r);
    if (x < min.x - m.r || x > max.x + m.r || y < min.y - m.r || y > max.y + m.r) continue;
    shown.push({ key: key, tile: tile, x: x, y: y });

    // Skinned tiles have a canvas of their own (paintSkins), except under the hot zones.
    var warmth = heat && heat[key];
    if (warmth !== undefined && warmth !== null || !owner.skin || heat || clocks) {
      pen.beginPath();
      trace(pen, x, y, m.r);
      if (warmth !== undefined && warmth !== null) {
        pen.fillStyle = heatColour(warmth);
        pen.globalAlpha = 0.55 + 0.25 * warmth;
      } else if (clocks && clocks[key] && clocks[key].urgency !== 'calm') {
        pen.fillStyle = CLOCK_COLOURS[clocks[key].urgency];
        pen.globalAlpha = 0.8;
      } else {
        pen.fillStyle = owner.colour;
        // The higher the level, the fuller the colour. Far out a tile is a dot, and has to show at all.
        pen.globalAlpha = m.r < 5 ? 0.75 : 0.18 + 0.055 * tile.l;
      }
      pen.fill();
      if (m.r >= 6) {
        pen.strokeStyle = owner.colour;
        pen.globalAlpha = 0.35;
        pen.lineWidth = 1;
        pen.stroke();
      }
    }

    for (var i = 0; i < 6; i++) {
      if (ownerOf(tiles[keyOf(tile.c + ACROSS_EDGE[i][0], tile.r + ACROSS_EDGE[i][1])]) === owner) continue;
      var border = borders[tile.o] = borders[tile.o] || new Path2D(), next = CORNERS[(i + 1) % 6];
      border.moveTo(x + CORNERS[i][0] * m.r, y + CORNERS[i][1] * m.r);
      border.lineTo(x + next[0] * m.r, y + next[1] * m.r);
    }
  }
  pen.globalAlpha = 1;

  pen.lineCap = 'round';
  for (var o in borders) {
    pen.lineWidth = m.r < 5 ? 1 : owners[o].mine ? 3 : 2.2;
    pen.strokeStyle = owners[o].skin ? SKINS[owners[o].skin][1] : owners[o].colour;
    pen.stroke(borders[o]);
  }

  pen.beginPath();
  for (var crossedKey in crossed) trace(pen, m.x(crossed[crossedKey][0]), m.y(crossed[crossedKey][0], crossed[crossedKey][1]), m.r);
  pen.fillStyle = crossedColour;
  pen.globalAlpha = 0.4;
  pen.fill();
  pen.globalAlpha = 1;

  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  // Free tiles can be picked too, to buy them.
  Object.keys(picked).forEach(function(key){
    var place = placeOf(key);
    if (!ownerOf(tiles[key])) paintChosen(pen, m.x(place[0]), m.y(place[0], place[1]), m.r, true);
  });
  shown.forEach(function(spot){
    if (picked[spot.key] || openTile === spot.key) paintChosen(pen, spot.x, spot.y, m.r, picked[spot.key]);
    if (clocks && clocks[spot.key]) {
      if (m.r >= 14) paintClock(pen, spot.x, spot.y, m.r, clocks[spot.key], spot.tile.l);
    } else if (spot.tile.b > 0) {
      if (m.r >= 14) paintPill(pen, spot.x, spot.y, String(spot.tile.b));
      else if (m.r >= 4) { pen.beginPath(); pen.arc(spot.x, spot.y, 3, 0, 7); pen.fillStyle = '${AuroraColors.accentAmber}'; pen.fill(); }
    } else if (m.r >= 50) {
      pen.font = '700 14px sans-serif';
      pen.lineWidth = 4;
      pen.strokeStyle = 'rgba(0,0,0,.65)';
      pen.strokeText(String(spot.tile.l), spot.x, spot.y);
      pen.fillStyle = '#ffffff';
      pen.fillText(String(spot.tile.l), spot.x, spot.y);
    }
  });
}

/** The premium skins: a gradient that slowly turns. */
var SKIN_TURN_MS = 6000, SKIN_STEP_MS = 80;
var skinTurned = 0;
var skinsShown = false;
function paintSkins(pen, min, max, m){
  skinsShown = false;
  if (heat || clocks) return;
  var angle = skinTurned / SKIN_TURN_MS * 2 * Math.PI;
  var dx = Math.cos(angle) * m.r, dy = Math.sin(angle) * m.r;
  for (var key in tiles) {
    var tile = tiles[key], owner = ownerOf(tile);
    if (!owner || !owner.skin) continue;
    var x = m.x(tile.c), y = m.y(tile.c, tile.r);
    if (x < min.x - m.r || x > max.x + m.r || y < min.y - m.r || y > max.y + m.r) continue;
    skinsShown = true;
    var fill = pen.createLinearGradient(x - dx, y - dy, x + dx, y + dy), stops = SKINS[owner.skin];
    stops.forEach(function(colour, i){ fill.addColorStop(i / (stops.length - 1), colour); });
    pen.beginPath();
    trace(pen, x, y, m.r);
    pen.globalAlpha = 0.6 + 0.035 * tile.l;
    pen.fillStyle = fill;
    pen.fill();
  }
  pen.globalAlpha = 1;
}

var skinLayer = canvasLayer(paintSkins).addTo(map);
var tileLayer = canvasLayer(paintTiles).addTo(map);
function repaintTiles(){ skinLayer.repaint(); tileLayer.repaint(); }

var isOnScreen = true;
on('onScreen', function(d){ isOnScreen = d.on; });
if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  setInterval(function(){
    // The skins wait while the map zooms: painting them then would cost the zoom its frames.
    if (!skinsShown || !isOnScreen || isZooming) return;
    skinTurned = (skinTurned + SKIN_STEP_MS) % SKIN_TURN_MS;
    skinLayer.repaint();
  }, SKIN_STEP_MS);
}

on('tiles', function(d){
  owners = d.owners;
  tiles = {};
  d.tiles.forEach(function(t){ tiles[keyOf(t[0], t[1])] = { c: t[0], r: t[1], o: t[2], l: t[3], b: t[4] }; });
  repaintTiles();
  if (window.updateLabels) updateLabels();
});

/** Which tile a place on the map is in. */
function tileAt(latlng){
  var m = measure(), at = map.latLngToLayerPoint(latlng);
  var q = m.col(at.x), r = m.row(at.y, q), s = -q - r;
  var c = Math.round(q), w = Math.round(r), t = Math.round(s);
  if (Math.abs(c - q) > Math.abs(w - r) && Math.abs(c - q) > Math.abs(t - s)) c = -w - t;
  else if (Math.abs(w - r) > Math.abs(t - s)) w = -c - t;
  return { col: c, row: w };
}
`;

interface MapPageOptions {
  centre: MapSpot;
  /** What this map does on top of the streets and tiles. */
  script: string;
  css?: string;
}

const START_ZOOM = 16;

export function buildMapPage({ centre, script, css = '' }: MapPageOptions): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
<script src="https://unpkg.com/@maplibre/maplibre-gl-leaflet@0.1.4/leaflet-maplibre-gl.js"></script>
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:100%;height:100%;overflow:hidden;background:${GROUND}}
#map{width:100%;height:100%;background:${GROUND};-webkit-tap-highlight-color:transparent}
.picture-map .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.85) contrast(.9) saturate(.5)}
.leaflet-container .leaflet-control-attribution{font-size:8px;line-height:12px;padding:0 6px;background:transparent;color:rgba(255,255,255,.45)}
.leaflet-control-attribution a{color:inherit}
.dot{border-radius:50%;background:#fff;border:3px solid #111315;box-shadow:0 0 0 1px rgba(255,255,255,.35),0 2px 8px rgba(0,0,0,.6)}
${css}
</style>
</head>
<body>
<div id="map"></div>
<script>
function post(message){ if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message)); }
var listeners = {};
function on(type, listener){ listeners[type] = listener; }
function receive(event){
  var message;
  try { message = JSON.parse(event.data); } catch (e) { return; }
  if (message && listeners[message.type]) listeners[message.type](message);
}
document.addEventListener('message', receive);
window.addEventListener('message', receive);

var map = L.map('map', { center: [${centre.latitude},${centre.longitude}], zoom: ${START_ZOOM}, minZoom: 4, zoomControl: false });
map.attributionControl.setPrefix(false);
map.attributionControl.setPosition('bottomleft');

// How much of the map is covered at the top and the bottom, so "the middle" is the middle of what can be seen.
var pad = { top: 0, bottom: 0 };
on('pad', function(d){
  pad = d;
  document.querySelector('.leaflet-bottom').style.bottom = d.bottom + 'px';
  if (window.onPad) onPad();
});
function centreFor(latlng, zoom){
  return map.unproject(map.project(latlng, zoom).add([0, (pad.bottom - pad.top) / 2]), zoom);
}

var reportedZoom = null;
function reportView(){
  var b = map.getBounds();
  reportedZoom = map.getZoom();
  post({ type: 'view', minLat: b.getSouth(), minLng: b.getWest(), maxLat: b.getNorth(), maxLng: b.getEast() });
}
map.on('moveend', reportView);
// The app has tiles for half a screen more on every side, which is one zoom level. Further out it needs new ones before the fingers let go.
map.on('zoom', function(){ if (map.getZoom() < reportedZoom - 1) reportView(); });

${STREET_MAP_SCRIPT}
${TILES_SCRIPT}
${script}

addStreetMap();
post({ type: 'ready' });
reportView();
</script>
</body>
</html>`;
}
