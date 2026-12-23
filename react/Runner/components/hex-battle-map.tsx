/**
 * Hex Battle Map – the tappable individual-hex view of the Compete screen.
 *
 * Unlike territory-map.tsx (which draws each runner's territory as one big
 * unioned polygon, read-only), this renders the *actual* hex grid from
 * get_hexes_in_bounds — every cell, claimed or neutral, with its owner,
 * defense level and bounty total — and reports taps back so the parent can
 * open the fortify/bounty action sheet. A hex can be owned by an individual
 * OR a clan (never both, see migrations/017_clan_hex_warfare.sql) — clan
 * hexes render in the clan's color with a dashed outline instead of the
 * owner's trail color, and "mine" highlighting follows whichever side
 * (your active clan, or yourself) the viewer is currently playing as.
 *
 * `viewMode` drives the same underlying grid two different ways from the
 * Compete screen's Solo/Groups toggle: 'individual' colors every claimed hex
 * by its owner (clan or solo); 'group' treats only clan-owned hexes as
 * "claimed" — solo-owned hexes fall back to the neutral mesh styling so the
 * board reads as groups fighting over tiles, not individual noise.
 *
 * Two premium-only extras layer on top, both opt-in via props: an
 * individually-owned hex can carry a premium skin (rainbow/gold/sparkle —
 * premium_hex_skin) that replaces its trail color, and `heatMode` overlays a translucent, non-interactive
 * "hot zones" tint from get_hex_heat_in_bounds showing which claimed hexes
 * have been fought over most recently (green = calm through dark purple =
 * hottest).
 */

import { useRef, useEffect, useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { MapSpot } from '@/components/profile/map-spot';
import { HEX_SKIN_STOPS } from '@/constants/hex-skins';
import { AuroraColors, Colors } from '@/constants/theme';
import { HexCell, HexHeatCell, PremiumHexSkin, TerritoryGeoJSON } from '@/services/supabase';
import { HexCellId, hexCellKey } from '@/services/territoryService';

export interface HexBattleMapProps {
  /** Where the runner is. Null without a GPS fix, which only works together with `focus`. */
  location: MapSpot | null;
  /** Opens the map here instead of around the runner. A new object while the map is open moves it there. */
  focus?: MapSpot | null;
  colors: typeof Colors.light;
  myUserId: string;
  /** The clan the viewer currently represents, if any — drives "mine" highlighting for clan hexes. */
  myGroupId: string | null;
  /** 'individual' (default): color every claimed hex by its owner. 'group': only clan-owned hexes read as claimed — solo-owned hexes render as neutral mesh. */
  viewMode?: 'individual' | 'group';
  cells: HexCell[];
  /** Hexes currently queued for a multi-hex bounty placement — drawn with a bright dashed outline. */
  selected: HexCellId[];
  /** Premium-only "hot zones" overlay — see get_hex_heat_in_bounds. Ignored (and cleared) while false. */
  heatMode?: boolean;
  heatCells?: HexHeatCell[];
  onBoundsChanged?: (minLat: number, maxLat: number, minLng: number, maxLng: number) => void;
  onHexTap: (cell: HexCell) => void;
}

interface CellFeatureProps {
  key: string;
  col: number;
  row: number;
  userId: string | null;
  /** Already resolved to the clan's color when the hex is clan-owned, else the owner's trail color. */
  trailColor: string;
  /** The owner's premium skin, if any — only rendered for individually-owned hexes (see hasSkin() in buildHTML). */
  hexSkin: PremiumHexSkin | null;
  groupId: string | null;
  level: number | null;
  maxLevel: number | null;
  bountyTotal: number;
}

/** One slowly turning gradient per premium skin. Tiles use it as their fill: `url(#hex-skin-gold)`. */
const skinGradients = Object.entries(HEX_SKIN_STOPS)
  .map(([skin, stops]) => {
    const stopTags = stops
      .map((color, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="${color}"/>`)
      .join('');
    return `<linearGradient id="hex-skin-${skin}" x1="0" y1="0" x2="1" y2="1">${stopTags}<animateTransform attributeName="gradientTransform" type="rotate" from="0 0.5 0.5" to="360 0.5 0.5" dur="6s" repeatCount="indefinite"/></linearGradient>`;
  })
  .join('');

const buildHTML = (centre: MapSpot, isDark: boolean) => {
  // `dark` read as near-black and unreadable against the app's own near-black UI —
  // `liberty` is OpenFreeMap's standard colored style, far more legible as an inset.
  const styleUrl = isDark
    ? 'https://tiles.openfreemap.org/styles/liberty'
    : 'https://tiles.openfreemap.org/styles/positron';

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<link rel="stylesheet" href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"><\/script>
<script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"><\/script>
<script src="https://unpkg.com/@maplibre/maplibre-gl-leaflet@0.1.4/leaflet-maplibre-gl.js"><\/script>
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:100%;height:100%;overflow:hidden}
#map{width:100%;height:100%;background:${AuroraColors.mapBase}}
.leaflet-control-attribution{font-size:9px!important}
.dot{width:18px;height:18px;border-radius:50%;background:${AuroraColors.primary};border:3px solid ${AuroraColors.text};animation:p 2s infinite}
/* Zoomed out, a hex is no bigger than the dot, so it turns into a ring that shows the hex you stand on. */
.zoomed-out .dot{background:transparent}
@keyframes p{0%{box-shadow:0 0 0 0 rgba(201,213,74,.5)}70%{box-shadow:0 0 0 14px rgba(201,213,74,0)}100%{box-shadow:0 0 0 0 rgba(201,213,74,0)}}
.bounty-label{background:rgba(232,194,60,.92);color:#12160A;font-size:11px;font-weight:700;padding:2px 6px;border-radius:4px;border:none;box-shadow:none;white-space:nowrap}
.bounty-label:before{display:none}
.level-label{background:transparent;color:#fff;font-size:13px;font-weight:800;text-shadow:0 0 3px #000,0 0 4px #000;border:none;box-shadow:none;padding:0}
.level-label:before{display:none}
/* Holds the skin gradients. Not display:none: gradients in a hidden svg don't paint in every browser. */
#skin-defs{position:absolute;width:0;height:0}
</style>
</head>
<body>
<svg id="skin-defs" aria-hidden="true"><defs>${skinGradients}</defs></svg>
<div id="map"></div>
<script>
var MINE_COLOR = '${AuroraColors.primary}';
// Hexes only read their defense-level number once zoomed in enough for the
// text to be legible inside one ~43m cell.
var LEVEL_LABEL_ZOOM = 18;
// Below this zoom a hex is under 10px wide and its border covers all of it,
// so the border takes the hex's own color instead of marking it as mine.
var OWN_COLOR_BORDER_ZOOM = 15;
var START_ZOOM = 16;
var map=L.map('map',{center:[${centre.latitude},${centre.longitude}],zoom:START_ZOOM,zoomControl:false,renderer:L.canvas({padding:0.5})});
// The vector basemap needs WebGL and a live fetch of the style JSON from
// tiles.openfreemap.org — either can fail (restricted WebView, weak signal,
// low power mode), and L.maplibreGL() throws synchronously when it does.
// Uncaught, that exception halts the rest of this script, so the hex grid
// below never draws and taps never register — the gameplay itself silently
// breaks over a basemap that's just decoration. Fall back to plain raster
// tiles (same proven approach as the live-run map) instead of letting it
// take everything else down with it.
try{
  L.maplibreGL({style:'${styleUrl}',attribution:'&copy; OpenFreeMap &copy; OpenStreetMap contributors'}).addTo(map);
}catch(e){
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19}).addTo(map);
}

var dotIcon=L.divIcon({className:'dot',iconSize:[18,18],iconAnchor:[9,9]});
var dot=null; // added by the first 'loc' message

// Most hexes stay on the map's own canvas renderer (fast at thousands of
// cells). Only the few with a premium skin get their own small SVG-rendered
// layer, since a canvas shape can't be filled with an SVG gradient.
var svgRenderer=L.svg({padding:0.5});
var hexLayer=L.layerGroup().addTo(map);
var skinLayer=L.layerGroup().addTo(map);
var heatLayer=L.layerGroup().addTo(map);
var myIds=[];
var myGroupId=null;
var viewMode='individual';
var selectedSet={};
var layersByKey={};
var propsByKey={};
var currentZoom=map.getZoom();
var heatOn=false;
var lastHeatFc=null;
var lastFc=null;

// Premium "hot zones" gradient — most-contested to calmest. Interpolated,
// not bucketed, so it reads as a smooth temperature rather than hard bands.
var HEAT_STOPS=[
  [0.00,[67,160,71]],   // green — calm
  [0.17,[253,216,53]],  // yellow
  [0.34,[251,140,0]],   // orange
  [0.50,[229,57,53]],   // red
  [0.67,[139,0,0]],     // dark red
  [0.84,[106,13,173]],  // purple
  [1.00,[46,8,84]]      // dark purple — hottest
];
function heatColor(t){
  t=Math.max(0,Math.min(1,t));
  for(var i=0;i<HEAT_STOPS.length-1;i++){
    var a=HEAT_STOPS[i], b=HEAT_STOPS[i+1];
    if(t>=a[0] && t<=b[0]){
      var lt=(t-a[0])/((b[0]-a[0])||1);
      var r=Math.round(a[1][0]+(b[1][0]-a[1][0])*lt);
      var g=Math.round(a[1][1]+(b[1][1]-a[1][1])*lt);
      var bl=Math.round(a[1][2]+(b[1][2]-a[1][2])*lt);
      return 'rgb('+r+','+g+','+bl+')';
    }
  }
  var last=HEAT_STOPS[HEAT_STOPS.length-1][1];
  return 'rgb('+last[0]+','+last[1]+','+last[2]+')';
}
function drawHeat(fc){
  heatLayer.clearLayers();
  if(!heatOn || !fc || !fc.features || !fc.features.length) return;
  var maxFlip=1;
  fc.features.forEach(function(f){ if(f.properties.flipCount>maxFlip) maxFlip=f.properties.flipCount; });
  L.geoJSON(fc, {
    interactive:false,
    style:function(feature){
      var t=feature.properties.flipCount/maxFlip;
      return{color:'rgba(255,255,255,0.25)',weight:1,fillColor:heatColor(t),fillOpacity:0.55+0.25*t};
    }
  }).addTo(heatLayer);
}

// In 'group' view only clan-owned hexes count as "claimed" — a solo-owned
// hex falls back to the same neutral styling as a truly unclaimed one, so
// the board reads as groups fighting over tiles instead of individual noise.
function isOwned(p){
  return viewMode==='group' ? !!p.groupId : !!p.userId;
}

// Mirrors territoryService.ts's isHexAlly() — "is this mine to heal": any
// hex I hold myself, plus my active clan's.
function isAlly(p){
  if(viewMode==='group') return !!(myGroupId && p.groupId && p.groupId===myGroupId);
  if(!p.userId) return false;
  return myIds.indexOf(p.userId)!==-1 || !!(myGroupId && p.groupId===myGroupId);
}

function styleForCell(p){
  if(selectedSet[p.key]){
    return{color:'#FFFFFF',weight:3,opacity:1,dashArray:'4,3',fillColor:p.trailColor,fillOpacity:isOwned(p)?0.5:0.2};
  }
  if(!isOwned(p)){
    return{color:'rgba(255,255,255,0.22)',weight:1,opacity:0.4,fillColor:'#6B7280',fillOpacity:0.10,dashArray:null};
  }
  // Darker fill = higher defense level (1..10) — strength reads at a glance
  // without tapping every hex. Spans nearly transparent to almost opaque
  // across the full 10-level range.
  var lvl=p.level||1, maxLvl=p.maxLevel||2;
  var fillOp=0.18+0.70*((lvl-1)/9);
  var mine=isAlly(p);
  var skin=hasSkin(p) ? 'url(#hex-skin-'+p.hexSkin+')' : null;
  // A skin has to be recognizable on a level 1 hex too, so it starts denser.
  if(skin) fillOp=0.60+0.35*((lvl-1)/9);
  if(currentZoom<OWN_COLOR_BORDER_ZOOM){
    return{color:skin||p.trailColor,weight:1.5,opacity:1,fillColor:skin||p.trailColor,fillOpacity:Math.max(fillOp,0.6),dashArray:null};
  }
  return{
    color: mine ? MINE_COLOR : p.trailColor,
    weight: mine ? 2.5 : (1+(maxLvl-1)*0.3),
    opacity: mine ? 0.95 : 0.6,
    fillColor: skin || p.trailColor,
    fillOpacity: fillOp,
    dashArray: p.groupId ? '5,3' : null
  };
}

// A bounty label takes priority (rarer, more urgent to notice); otherwise,
// once zoomed in past LEVEL_LABEL_ZOOM, show the hex's numeric defense
// level instead. Never both at once on the same hex.
function tooltipContent(p){
  if(p.bountyTotal > 0) return '\\u{1F4B0} ' + p.bountyTotal;
  if(isOwned(p) && currentZoom >= LEVEL_LABEL_ZOOM) return String(p.level||1);
  return null;
}

function updateTooltip(layer, p){
  var content = tooltipContent(p);
  if(content == null){
    if(layer.getTooltip()) layer.unbindTooltip();
    return;
  }
  var className = p.bountyTotal > 0 ? 'bounty-label' : 'level-label';
  var existing = layer.getTooltip();
  if(!existing || existing.getContent() !== content || layer._labelClass !== className){
    if(existing) layer.unbindTooltip();
    layer.bindTooltip(content, { className: className, permanent:true, direction:'center' });
    layer._labelClass = className;
  }
}

// Only an individually-owned hex (no clan) carries its owner's personal
// skin — a clan hex already reads via the clan's color/dashed outline.
// Skins are off in heat mode: the heat tint lives on the canvas, underneath
// the SVG layer, so a skinned hex would hide its own heat.
function hasSkin(p){
  return !!(p.hexSkin && p.hexSkin !== 'solid' && !p.groupId && !heatOn);
}

function onEachCellFeature(feature, layer){
  var p = feature.properties;
  layersByKey[p.key] = layer;
  propsByKey[p.key] = p;
  layer.on('click', function(){
    if(window.ReactNativeWebView){
      window.ReactNativeWebView.postMessage(JSON.stringify({type:'hexTap', col:p.col, row:p.row}));
    }
  });
  updateTooltip(layer, p);
}

function draw(fc){
  hexLayer.clearLayers();
  skinLayer.clearLayers();
  layersByKey = {};
  propsByKey = {};
  if(!fc || !fc.features) return;
  var plain = {type:'FeatureCollection', features:[]};
  var skinned = {type:'FeatureCollection', features:[]};
  fc.features.forEach(function(f){
    (hasSkin(f.properties) ? skinned : plain).features.push(f);
  });
  // smoothFactor 0: Leaflet otherwise drops corners of small hexes when zoomed out.
  L.geoJSON(plain, {
    smoothFactor: 0,
    style: function(feature){ return styleForCell(feature.properties); },
    onEachFeature: onEachCellFeature
  }).addTo(hexLayer);
  if(skinned.features.length){
    L.geoJSON(skinned, {
      renderer: svgRenderer,
      smoothFactor: 0,
      style: function(feature){ return styleForCell(feature.properties); },
      onEachFeature: onEachCellFeature
    }).addTo(skinLayer);
  }
}

function redrawStyles(){
  for(var key in propsByKey){
    if(!propsByKey.hasOwnProperty(key)) continue;
    var layer = layersByKey[key];
    if(layer) layer.setStyle(styleForCell(propsByKey[key]));
  }
}

function refreshTooltips(){
  for(var key in propsByKey){
    if(!propsByKey.hasOwnProperty(key)) continue;
    var layer = layersByKey[key];
    if(layer) updateTooltip(layer, propsByKey[key]);
  }
}

map.on('zoomend',function(){
  currentZoom = map.getZoom();
  document.body.classList.toggle('zoomed-out', currentZoom <= 15);
  redrawStyles();
  refreshTooltips();
});

map.on('moveend',function(){
  if(window.ReactNativeWebView){
    var b=map.getBounds();
    window.ReactNativeWebView.postMessage(JSON.stringify({type:'bounds',s:b.getSouth(),n:b.getNorth(),w:b.getWest(),e:b.getEast()}));
  }
});

function msg(d){
  if(d.type==='loc'){
    if(dot) dot.setLatLng([d.lat,d.lng]);
    else dot=L.marker([d.lat,d.lng],{icon:dotIcon}).addTo(map);
  }
  if(d.type==='me'){myIds=d.ids||[]; myGroupId=d.groupId||null; redrawStyles();}
  if(d.type==='viewMode'){viewMode=d.mode||'individual'; redrawStyles(); refreshTooltips();}
  if(d.type==='cells'){lastFc=d.fc; draw(d.fc)}
  if(d.type==='selected'){
    selectedSet={};
    (d.keys||[]).forEach(function(k){selectedSet[k]=true;});
    redrawStyles();
  }
  // Not an animated pan: the new place can be another town, and Leaflet loses tiles on a slide that long.
  if(d.type==='focus'){map.setView([d.lat,d.lng],START_ZOOM)}
  if(d.type==='heatMode'){
    var heatChanged=heatOn!==!!d.on;
    heatOn=!!d.on;
    if(heatChanged) draw(lastFc); // moves skinned hexes between the SVG layer and the canvas
    drawHeat(lastHeatFc);
  }
  if(d.type==='heatCells'){lastHeatFc=d.fc; drawHeat(d.fc);}
}
document.addEventListener('message',function(e){try{msg(JSON.parse(e.data))}catch(x){}});
window.addEventListener('message',function(e){try{msg(JSON.parse(e.data))}catch(x){}});

if(window.ReactNativeWebView){
  var b=map.getBounds();
  window.ReactNativeWebView.postMessage(JSON.stringify({type:'ready'}));
  window.ReactNativeWebView.postMessage(JSON.stringify({type:'bounds',s:b.getSouth(),n:b.getNorth(),w:b.getWest(),e:b.getEast()}));
}
<\/script>
</body>
</html>`;
};

// Only until there is a place to show; the Compete screen never opens the map without one.
const NOWHERE: MapSpot = { latitude: 0, longitude: 0 };

export default function HexBattleMap({
  location,
  focus = null,
  colors,
  myUserId,
  myGroupId,
  viewMode = 'individual',
  cells,
  selected,
  heatMode = false,
  heatCells = [],
  onBoundsChanged,
  onHexTap,
}: HexBattleMapProps) {
  const webRef = useRef<WebView>(null);
  const isReady = useRef(false);
  const onBoundsRef = useRef(onBoundsChanged);
  onBoundsRef.current = onBoundsChanged;
  const onHexTapRef = useRef(onHexTap);
  onHexTapRef.current = onHexTap;

  const isDark = colors === Colors.dark;

  // Built once per mount; every later update travels over the postMessage
  // bridge (see running-map.tsx / territory-map.tsx for why — baking live
  // values into `source.html` forces a full WebView reload on every change).
  const initialCentreRef = useRef(focus ?? location ?? NOWHERE);
  const html = useMemo(() => buildHTML(initialCentreRef.current, isDark), [isDark]);

  const send = useCallback((msg: object) => {
    if (webRef.current && isReady.current) {
      webRef.current.postMessage(JSON.stringify(msg));
    }
  }, []);

  const latitude = location?.latitude;
  const longitude = location?.longitude;
  const sendLocation = useCallback(() => {
    if (latitude !== undefined && longitude !== undefined) send({ type: 'loc', lat: latitude, lng: longitude });
  }, [latitude, longitude, send]);

  useEffect(sendLocation, [sendLocation]);

  useEffect(() => {
    if (focus) send({ type: 'focus', lat: focus.latitude, lng: focus.longitude });
  }, [focus, send]);

  useEffect(() => {
    send({ type: 'me', ids: myUserId ? [myUserId] : [], groupId: myGroupId });
  }, [myUserId, myGroupId, send]);

  useEffect(() => {
    send({ type: 'viewMode', mode: viewMode });
  }, [viewMode, send]);

  const cellsByKey = useMemo(() => {
    const map = new Map<string, HexCell>();
    cells.forEach((c) => map.set(`${c.hexCol},${c.hexRow}`, c));
    return map;
  }, [cells]);

  const featureCollection = useMemo(
    () => ({
      type: 'FeatureCollection',
      features: cells.map((c) => ({
        type: 'Feature',
        properties: {
          key: `${c.hexCol},${c.hexRow}`,
          col: c.hexCol,
          row: c.hexRow,
          userId: c.userId,
          trailColor: (c.ownerGroupId ? c.groupColor : c.trailColor) || '#6B7280',
          hexSkin: c.hexSkin,
          groupId: c.ownerGroupId,
          level: c.level,
          maxLevel: c.maxLevel,
          bountyTotal: c.bountyTotal,
        } as CellFeatureProps,
        geometry: c.geojson as TerritoryGeoJSON,
      })),
    }),
    [cells],
  );

  useEffect(() => {
    send({ type: 'cells', fc: featureCollection });
  }, [featureCollection, send]);

  const selectedKeys = useMemo(() => selected.map(hexCellKey), [selected]);
  useEffect(() => {
    send({ type: 'selected', keys: selectedKeys });
  }, [selectedKeys, send]);

  const heatFeatureCollection = useMemo(
    () => ({
      type: 'FeatureCollection',
      features: heatCells.map((c) => ({
        type: 'Feature',
        properties: { flipCount: c.flipCount },
        geometry: c.geojson as TerritoryGeoJSON,
      })),
    }),
    [heatCells],
  );

  useEffect(() => {
    send({ type: 'heatCells', fc: heatFeatureCollection });
  }, [heatFeatureCollection, send]);

  useEffect(() => {
    send({ type: 'heatMode', on: heatMode });
  }, [heatMode, send]);

  const handleMessage = useCallback(
    (event: { nativeEvent: { data: string } }) => {
      try {
        const d = JSON.parse(event.nativeEvent.data);
        if (d.type === 'ready') {
          isReady.current = true;
          sendLocation();
          if (focus && focus !== initialCentreRef.current) {
            send({ type: 'focus', lat: focus.latitude, lng: focus.longitude });
          }
          send({ type: 'me', ids: myUserId ? [myUserId] : [], groupId: myGroupId });
          send({ type: 'viewMode', mode: viewMode });
          send({ type: 'cells', fc: featureCollection });
          send({ type: 'selected', keys: selectedKeys });
          send({ type: 'heatCells', fc: heatFeatureCollection });
          send({ type: 'heatMode', on: heatMode });
        }
        if (d.type === 'bounds' && onBoundsRef.current) {
          onBoundsRef.current(d.s, d.n, d.w, d.e);
        }
        if (d.type === 'hexTap') {
          const cell = cellsByKey.get(`${d.col},${d.row}`);
          if (cell) onHexTapRef.current(cell);
        }
      } catch {}
    },
    [sendLocation, focus, myUserId, myGroupId, viewMode, featureCollection, selectedKeys, heatFeatureCollection, heatMode, cellsByKey, send],
  );

  return (
    <View style={styles.container}>
      <WebView
        ref={webRef}
        source={{ html }}
        style={styles.webview}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        onMessage={handleMessage}
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        cacheEnabled
        startInLoadingState={false}
        onShouldStartLoadWithRequest={(r) => r.url.startsWith('about:') || r.url.startsWith('data:')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  webview: { flex: 1, backgroundColor: 'transparent' },
});
