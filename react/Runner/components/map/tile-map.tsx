/** The map of the Map tab: everybody's tiles, with names on the land. */
import { useMemo, useState, type Ref } from 'react';

import { LIVE_CSS, LIVE_SCRIPT } from '@/components/map/live-script';
import { buildMapPage, toClocksMessage } from '@/components/map/map-page';
import { MapPageView, type MapMessage, type MapPageHandle } from '@/components/map/map-page-view';
import type { MapSpot } from '@/components/profile/map-spot';
import { hexCellKey, type HexCellId, type MapBounds } from '@/services/territoryService';
import type { TileClock } from '@/services/tileClocks';

const SCRIPT = `
var labels = [];
/** Writes each owner's name on the part of their land that's in view. The biggest first: a name that would cover another one stays away. */
function updateLabels(){
  labels.forEach(function(label){ map.removeLayer(label); });
  labels = [];
  if (clocks) return; // a name would cover the days
  var m = measure(), size = map.getSize();
  var from = map.containerPointToLayerPoint([0, pad.top]), to = map.containerPointToLayerPoint([size.x, size.y - pad.bottom]);
  var lands = {};
  for (var key in tiles) {
    var tile = tiles[key], owner = ownerOf(tile);
    if (!owner || !owner.label) continue;
    var x = m.x(tile.c), y = m.y(tile.c, tile.r);
    if (x < from.x || x > to.x || y < from.y || y > to.y) continue;
    var land = lands[tile.o] = lands[tile.o] || { owner: owner, spots: [], x: 0, y: 0 };
    land.spots.push([x, y]); land.x += x; land.y += y;
  }
  var taken = [];
  Object.keys(lands).map(function(o){ return lands[o]; })
    .sort(function(a, b){ return b.spots.length - a.spots.length; })
    .forEach(function(land){
      var n = land.spots.length, mx = land.x / n, my = land.y / n;
      var spot = land.spots.reduce(function(best, s){
        return Math.pow(s[0] - mx, 2) + Math.pow(s[1] - my, 2) < Math.pow(best[0] - mx, 2) + Math.pow(best[1] - my, 2) ? s : best;
      });
      var x = spot[0], places = [spot[1]];
      // On a small piece of land the name would hide all of it, so there it goes above, or else below.
      if (n * m.r * m.r < 9000) {
        var ys = land.spots.map(function(s){ return s[1]; });
        places = [Math.min.apply(null, ys) - m.r - 16, Math.max.apply(null, ys) + m.r + 16];
      }

      var pill = document.createElement('div'), colour = document.createElement('i');
      pill.className = 'land';
      colour.style.background = land.owner.colour;
      pill.appendChild(colour);
      pill.appendChild(document.createTextNode(land.owner.label)); // people choose their own names, so never as HTML
      document.body.appendChild(pill);
      var half = pill.offsetWidth / 2;
      document.body.removeChild(pill);

      x = Math.max(from.x + half + 8, Math.min(to.x - half - 8, x));
      var boxes = places.map(function(y){ y = Math.max(from.y + 16, y); return [x - half - 6, y - 14, x + half + 6, y + 14]; });
      var box = boxes.filter(function(a){
        return !taken.some(function(b){ return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]; });
      })[0];
      if (!box) return;
      taken.push(box);
      labels.push(L.marker(map.layerPointToLatLng([x, box[1] + 14]), {
        interactive: false,
        keyboard: false,
        icon: L.divIcon({ className: 'land-holder', iconSize: [0, 0], html: pill })
      }).addTo(map));
    });
}

var dot = null;
on('location', function(d){
  if (dot) dot.setLatLng([d.latitude, d.longitude]);
  else dot = L.marker([d.latitude, d.longitude], { interactive: false, icon: L.divIcon({ className: 'dot', iconSize: [20, 20] }) }).addTo(map);
});
// Not a slide: the new place can be another town, and the map loses its streets on a way that long.
on('focus', function(d){ map.setView(centreFor([d.latitude, d.longitude], d.zoom), d.zoom, { animate: false }); });
on('onlyGroups', function(d){ onlyGroups = d.on; repaintTiles(); updateLabels(); });
on('picked', function(d){ picked = {}; d.keys.forEach(function(key){ picked[key] = true; }); repaintTiles(); });
on('heat', function(d){
  heat = null;
  if (d.tiles) {
    var most = Math.max.apply(null, d.tiles.map(function(t){ return t[2]; }).concat(1));
    heat = {};
    d.tiles.forEach(function(t){ heat[keyOf(t[0], t[1])] = t[2] / most; });
  }
  repaintTiles();
});
on('clocks', function(d){
  clocks = null;
  if (d.tiles) {
    clocks = {};
    d.tiles.forEach(function(t){ clocks[keyOf(t[0], t[1])] = { short: t[2], long: t[3], urgency: t[4] }; });
  }
  repaintTiles();
  updateLabels();
});

/** Moves the map up when the sheet about the open tile would cover that tile. */
function uncoverOpenTile(){
  if (!openTile) return;
  var place = placeOf(openTile), m = measure(), at = map.layerPointToContainerPoint([m.x(place[0]), m.y(place[0], place[1])]);
  var hidden = at.y + m.r + 24 - (map.getSize().y - pad.bottom);
  if (hidden > 0) map.panBy([0, hidden], { duration: 0.25 });
}
on('open', function(d){ openTile = d.key; repaintTiles(); uncoverOpenTile(); });
function onPad(){ uncoverOpenTile(); updateLabels(); }

map.on('moveend', updateLabels);
map.on('zoomend', function(){ document.body.classList.toggle('far', map.getZoom() < 15); });
map.on('click', function(e){ var tile = tileAt(e.latlng); post({ type: 'tap', col: tile.col, row: tile.row, isCloseUp: measure().r >= GRID_FROM_R }); });
`;

const CSS = `
.land-holder{width:0;height:0}
.land{position:absolute;transform:translate(-50%,-50%);display:inline-flex;align-items:center;white-space:nowrap;font:700 12px/24px sans-serif;color:#fff;padding:0 10px 0 9px;border-radius:8px;background:rgba(18,18,21,.9);pointer-events:none}
.land i{width:8px;height:8px;border-radius:50%;margin-right:6px}
.far .dot{width:12px!important;height:12px!important;margin:-6px 0 0 -6px!important;border-width:2px}
`;

/** Only until there is a place to show. The Map tab never opens the map without one. */
const NOWHERE: MapSpot = { latitude: 0, longitude: 0 };
const CLOSE_UP = 16;

interface TileMapProps {
  /** Where the runner is. Null while that isn't known. */
  location: MapSpot | null;
  /** Where to open. A new object while the map is open moves it there. */
  focus: MapSpot | null;
  /** From toTilesMessage(). */
  tiles: MapMessage;
  onlyGroups: boolean;
  picked: HexCellId[];
  openTile: HexCellId | null;
  /** The hot zones as [col, row, how often it changed hands], or null when they're off. */
  heat: [number, number, number][] | null;
  /** How long the runner's tiles have left, or null when that isn't shown. */
  clocks: TileClock[] | null;
  /** Who is running now, from toLiveMessage(). */
  live: MapMessage;
  isOnScreen: boolean;
  /** How much of the map is covered, in points. */
  coveredTop: number;
  coveredBottom: number;
  onMove: (view: MapBounds) => void;
  /** Close up, the grid is there and every tile is big enough to hit. */
  onTap: (tile: HexCellId, isCloseUp: boolean) => void;
  onRunner: (userId: string) => void;
  ref?: Ref<MapPageHandle>;
}

export function TileMap({
  location,
  focus,
  tiles,
  onlyGroups,
  picked,
  openTile,
  heat,
  clocks,
  live,
  isOnScreen,
  coveredTop,
  coveredBottom,
  onMove,
  onTap,
  onRunner,
  ref,
}: TileMapProps) {
  const [html] = useState(() => buildMapPage({ centre: focus ?? location ?? NOWHERE, script: SCRIPT + LIVE_SCRIPT, css: CSS + LIVE_CSS }));

  const latitude = location?.latitude;
  const longitude = location?.longitude;
  const openKey = openTile && hexCellKey(openTile);

  const state = [
    useMemo(() => ({ type: 'onScreen', on: isOnScreen }), [isOnScreen]),
    useMemo(() => ({ type: 'pad', top: coveredTop, bottom: coveredBottom }), [coveredTop, coveredBottom]),
    useMemo(
      () => (latitude === undefined ? null : { type: 'location', latitude, longitude }),
      [latitude, longitude],
    ),
    useMemo(() => focus && { type: 'focus', ...focus, zoom: CLOSE_UP }, [focus]),
    useMemo(() => ({ type: 'onlyGroups', on: onlyGroups }), [onlyGroups]),
    tiles,
    useMemo(() => ({ type: 'heat', tiles: heat }), [heat]),
    useMemo(() => toClocksMessage(clocks), [clocks]),
    live,
    useMemo(() => ({ type: 'picked', keys: picked.map(hexCellKey) }), [picked]),
    useMemo(() => ({ type: 'open', key: openKey }), [openKey]),
  ];

  const onEvent = (event: MapMessage) => {
    if (event.type === 'view') onMove(event as unknown as MapBounds);
    if (event.type === 'tap') onTap({ col: event.col as number, row: event.row as number }, event.isCloseUp === true);
    if (event.type === 'runner') onRunner(event.id as string);
  };

  return <MapPageView ref={ref} html={html} state={state} onEvent={onEvent} />;
}

