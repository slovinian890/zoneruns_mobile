/** The map of the Run tab: the tiles around the runner, and during a run the way they came and the way back to the start. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { buildMapPage } from '@/components/map/map-page';
import { MapPageView, type MapMessage, type MapPageHandle } from '@/components/map/map-page-view';
import type { MapSpot } from '@/components/profile/map-spot';
import { hexCellKey, latLngToHexCell, type MapBounds } from '@/services/territoryService';

const SCRIPT = `
var isRunning = false;
var trailColour = '#ffffff';
var trailShade = L.polyline([], { color: '#111315', weight: 9, opacity: .55, interactive: false }).addTo(map);
var trail = L.polyline([], { color: trailColour, weight: 5, interactive: false }).addTo(map);
var wayBackShade = L.polyline([], { color: '#111315', weight: 6, opacity: .6, interactive: false });
var wayBack = L.polyline([], { color: '#ffffff', weight: 3, dashArray: '2 8', interactive: false });
var startDot = null, dot = null;

// The map follows the runner until they drag it away. Then it leaves them alone for a while.
var isFollowing = true, followAgain = null;
function follow(){ clearTimeout(followAgain); isFollowing = true; }
map.on('dragstart', function(){ clearTimeout(followAgain); isFollowing = false; });
map.on('dragend', function(){
  clearTimeout(followAgain);
  followAgain = setTimeout(follow, isRunning ? 5000 : 20000);
});

/** The dashed line, as soon as the start is too far away to see that it's there. */
function drawWayBack(){
  var points = trail.getLatLngs(), isShown = isRunning && dot && points.length > 1 && dot.getLatLng().distanceTo(points[0]) > 60;
  [wayBackShade, wayBack].forEach(function(line){
    if (isShown) line.setLatLngs([dot.getLatLng(), points[0]]).addTo(map);
    else map.removeLayer(line);
  });
}

// Fixes come about once a second. Gliding for nearly that long makes the dot move evenly instead of hopping.
var GLIDE_MS = 900, FAR_M = 200, glideFrame = null;
on('location', function(d){
  var to = L.latLng(d.latitude, d.longitude);
  if (!dot) dot = L.marker(to, { interactive: false, zIndexOffset: 1000, icon: L.divIcon({ className: 'dot me', iconSize: [22, 22] }) }).addTo(map);
  var from = dot.getLatLng();
  cancelAnimationFrame(glideFrame);
  if (from.distanceTo(to) > FAR_M) {
    dot.setLatLng(to);
    drawWayBack();
    if (isFollowing && !isZooming) map.setView(centreFor(to, map.getZoom()), map.getZoom(), { animate: false });
    return;
  }
  var startedAt = null;
  function glide(now){
    if (startedAt === null) startedAt = now;
    var part = Math.min(1, (now - startedAt) / GLIDE_MS);
    dot.setLatLng([from.lat + (to.lat - from.lat) * part, from.lng + (to.lng - from.lng) * part]);
    drawWayBack();
    if (part < 1) glideFrame = requestAnimationFrame(glide);
  }
  glideFrame = requestAnimationFrame(glide);
  if (isFollowing && !isZooming) map.panTo(centreFor(to, map.getZoom()), { animate: true, duration: GLIDE_MS / 1000, easeLinearity: 1 });
});

function backToRunner(isAnimated){
  follow();
  if (dot) map.setView(centreFor(dot.getLatLng(), map.getZoom()), map.getZoom(), { animate: isAnimated });
}
on('locate', function(){
  follow();
  if (dot) map.setView(centreFor(dot.getLatLng(), 16), 16);
});
function onPad(){ if (isFollowing) backToRunner(false); }

on('run', function(d){
  trailColour = crossedColour = d.colour;
  trail.setStyle({ color: d.colour });
  document.documentElement.style.setProperty('--me', d.on ? d.colour : '#ffffff');
  if (d.on !== isRunning) {
    isRunning = d.on;
    if (d.on) follow();
  }
  drawWayBack();
  repaintTiles();
});
on('trail', function(d){
  if (d.fresh) {
    trail.setLatLngs([]); trailShade.setLatLngs([]); crossed = {};
    if (startDot) { map.removeLayer(startDot); startDot = null; }
  }
  d.points.forEach(function(p){ trail.addLatLng(p); trailShade.addLatLng(p); });
  d.crossed.forEach(function(t){ crossed[keyOf(t[0], t[1])] = t; });
  if (!startDot && trail.getLatLngs().length) {
    startDot = L.marker(trail.getLatLngs()[0], { interactive: false, icon: L.divIcon({ className: 'dot', iconSize: [16, 16] }) }).addTo(map);
  }
  drawWayBack();
  tileLayer.repaint();
});
`;

const CSS = `
:root{--me:#fff}
.me{background:var(--me)}
`;

interface RunMapProps {
  location: MapSpot;
  /** From toTilesMessage(). */
  tiles: MapMessage;
  /** The way so far, oldest point first. A new run starts with a new, shorter one. */
  route: MapSpot[];
  isRunning: boolean;
  trailColor: string;
  isOnScreen: boolean;
  coveredTop: number;
  coveredBottom: number;
  /** Counts up with every tap on the button that brings the map back to the runner. */
  locateTaps: number;
  onMove: (view: MapBounds) => void;
}

export function RunMap({
  location,
  tiles,
  route,
  isRunning,
  trailColor,
  isOnScreen,
  coveredTop,
  coveredBottom,
  locateTaps,
  onMove,
}: RunMapProps) {
  const page = useRef<MapPageHandle>(null);
  const [html] = useState(() => buildMapPage({ centre: location, script: SCRIPT, css: CSS }));
  const { latitude, longitude } = location;

  // A run has thousands of points, so only the new ones go to the page.
  const sentPoints = useRef(0);
  const crossedKeys = useRef(new Set<string>());
  const sendRoute = useCallback(
    (isFresh: boolean) => {
      if (isFresh) {
        sentPoints.current = 0;
        crossedKeys.current.clear();
      }
      const points = route.slice(sentPoints.current);
      if (points.length === 0 && !isFresh) return;
      sentPoints.current = route.length;

      const crossed = [];
      for (const point of points) {
        const tile = latLngToHexCell(point.latitude, point.longitude);
        const key = hexCellKey(tile);
        if (crossedKeys.current.has(key)) continue;
        crossedKeys.current.add(key);
        crossed.push([tile.col, tile.row]);
      }
      page.current?.send({
        type: 'trail',
        fresh: isFresh,
        points: points.map((point) => [point.latitude, point.longitude]),
        crossed,
      });
    },
    [route],
  );
  useEffect(() => sendRoute(route.length < sentPoints.current), [route, sendRoute]);

  const locateTapsBefore = useRef(locateTaps);
  useEffect(() => {
    if (locateTaps === locateTapsBefore.current) return;
    locateTapsBefore.current = locateTaps;
    page.current?.send({ type: 'locate' });
  }, [locateTaps]);

  const state = [
    useMemo(() => ({ type: 'onScreen', on: isOnScreen }), [isOnScreen]),
    useMemo(() => ({ type: 'pad', top: coveredTop, bottom: coveredBottom }), [coveredTop, coveredBottom]),
    useMemo(() => ({ type: 'run', on: isRunning, colour: trailColor }), [isRunning, trailColor]),
    useMemo(() => ({ type: 'location', latitude, longitude }), [latitude, longitude]),
    tiles,
  ];

  return (
    <MapPageView
      ref={page}
      html={html}
      state={state}
      // A page that has just loaded knows nothing about the run yet.
      onReady={() => sendRoute(true)}
      onEvent={(event) => event.type === 'view' && onMove(event as unknown as MapBounds)}
    />
  );
}
