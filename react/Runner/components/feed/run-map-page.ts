/**
 * The web page that draws one finished run: the same dark streets as the live
 * maps, with the run's tiles and its trail on top. It's either shown as a map to
 * drag and zoom, or turned into a picture (see map-picture-painter.tsx).
 */
import { STREET_MAP_SCRIPT } from '@/components/map/map-page';
import { AuroraColors } from '@/constants/theme';
import type { RunCard } from '@/services/supabase';
import { HEX_SIZE_M } from '@/services/territoryService';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

/** What to draw. It travels to the page as a message. */
export interface RunDrawing {
  /** [lng, lat] points */
  route: [number, number][] | null;
  center: [number, number] | null;
  /** [col, row] */
  tiles: [number, number][];
  color: string;
  /** Points at the top and bottom that something else covers, so the run is centered in what's left. */
  top: number;
  bottom: number;
}

export function describeRun(
  card: Pick<RunCard, 'route' | 'center' | 'tiles'>,
  trailColor: string | null | undefined,
  top = 0,
  bottom = 0,
): RunDrawing {
  // The color comes from another user's saved run, so only a real color is passed on.
  const color = trailColor && /^#[0-9a-f]{6}$/i.test(trailColor) ? trailColor : DEFAULT_TRAIL_COLOR;
  return { route: card.route, center: card.center, tiles: card.tiles, color, top, bottom };
}

export function buildRunMapPage(isPicture: boolean): string {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css"/>
<script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
<style>
html,body,#map{margin:0;width:100%;height:100%;overflow:hidden;background:${AuroraColors.mapGround}}
.maplibregl-ctrl-attrib{font-size:8px;background:transparent!important;color:rgba(255,255,255,.5)}
.maplibregl-ctrl-attrib a{color:inherit!important}
.maplibregl-ctrl-attrib-button{display:none!important}
</style>
</head>
<body>
<div id="map"></div>
<script>
var IS_PICTURE = ${isPicture};
function post(message){ if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message)); }
${STREET_MAP_SCRIPT}

var style = null, map = null;
function loadStyle(){
  if (!style) style = fetch(STYLE_URL).then(function(answer){ return answer.json(); }).then(recolour);
  return style;
}

// Same grid as hex_polygon() on the server.
var RADIUS = 6378137, SIZE = ${HEX_SIZE_M};
function toPlace(x, y){
  return [x / RADIUS * 180 / Math.PI, Math.atan(Math.sinh(y / RADIUS)) * 180 / Math.PI];
}
function hexRing(tile){
  var cx = tile[0] * 1.5 * SIZE, cy = Math.sqrt(3) * (tile[0] / 2 + tile[1]) * SIZE;
  return [0, 1, 2, 3, 4, 5, 0].map(function(i){
    return toPlace(cx + SIZE * Math.cos(i * Math.PI / 3), cy + SIZE * Math.sin(i * Math.PI / 3));
  });
}

function draw(d, done, failed){
  loadStyle().then(function(streets){
    var rings = d.tiles.map(hexRing);
    var places = rings.reduce(function(all, ring){ return all.concat(ring); }, []).concat(d.route || []);
    var view = { center: d.center || [0, 0], zoom: 12 };
    if (places.length) {
      var box = new maplibregl.LngLatBounds(places[0], places[0]);
      places.forEach(function(place){ box.extend(place); });
      view = { bounds: box, fitBoundsOptions: { maxZoom: 16, padding: { top: 22 + d.top, bottom: 22 + d.bottom, left: 22, right: 22 } } };
    }
    if (map) map.remove();
    map = new maplibregl.Map(Object.assign({
      container: 'map', style: JSON.parse(JSON.stringify(streets)), interactive: !IS_PICTURE, fadeDuration: 0,
      preserveDrawingBuffer: IS_PICTURE, pixelRatio: Math.min(2.5, window.devicePixelRatio || 1),
      dragRotate: false, pitchWithRotate: false, touchPitch: false, attributionControl: false
    }, view));
    if (!IS_PICTURE) map.addControl(new maplibregl.AttributionControl({ compact: false, customAttribution: CREDIT }), 'bottom-left');
    map.on('load', function(){
      map.addSource('tiles', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: rings.map(function(ring){ return [ring]; }) } } });
      map.addLayer({ id: 'tile-fill', type: 'fill', source: 'tiles', paint: { 'fill-color': d.color, 'fill-opacity': 0.34 } });
      map.addLayer({ id: 'tile-edge', type: 'line', source: 'tiles', paint: { 'line-color': d.color, 'line-width': 1.2, 'line-opacity': 0.9 } });
      if (d.route) {
        map.addSource('route', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: d.route } } });
        var round = { 'line-cap': 'round', 'line-join': 'round' };
        // The tiles share the trail's color, so a white edge keeps the trail readable on top of them.
        map.addLayer({ id: 'route-glow', type: 'line', source: 'route', layout: round, paint: { 'line-color': d.color, 'line-width': 16, 'line-opacity': 0.3 } });
        map.addLayer({ id: 'route-edge', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#ffffff', 'line-width': 7.5 } });
        map.addLayer({ id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-color': d.color, 'line-width': 4.5 } });
      }
      map.once('idle', done);
    });
  }).catch(function(){ style = null; failed(); });
}

function receive(event){
  var message;
  try { message = JSON.parse(event.data); } catch (e) { return; }
  if (!message || message.type !== 'draw') return;
  draw(message.drawing, function(){
    if (IS_PICTURE) post({ type: 'picture', key: message.key, jpeg: map.getCanvas().toDataURL('image/jpeg', 0.86).split(',')[1] });
  }, function(){ post({ type: 'failed', key: message.key }); });
}
document.addEventListener('message', receive);
window.addEventListener('message', receive);
post({ type: 'ready' });
</script>
</body>
</html>`;
}
