import { memo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

import { AuroraColors } from '@/constants/theme';
import type { HeatTile } from '@/services/profileCardService';
import { HEX_SIZE_M } from '@/services/territoryService';

/** From the least run through to the most. */
export const HEAT_STEPS = [
  { minRuns: 1, label: '1', opacity: 0.2 },
  { minRuns: 2, label: '2-3', opacity: 0.4 },
  { minRuns: 4, label: '4-7', opacity: 0.62 },
  { minRuns: 8, label: '8+', opacity: 0.88 },
];

export function getHeatOpacity(runs: number): number {
  const step = HEAT_STEPS.findLast(({ minRuns }) => runs >= minRuns) ?? HEAT_STEPS[0];
  return step.opacity;
}

/** In map metres, which are about 1.4 real ones in Slovenia. */
const AREA_SIZE_M = 6000;

/**
 * The tiles of the area (about 12 km across) with the most running in it. The
 * map opens on these, so one run on holiday doesn't zoom it out over Europe.
 */
export function getHomeTiles(tiles: HeatTile[]): HeatTile[] {
  const areaOf = ([col, row]: HeatTile): [number, number] => [
    Math.floor((col * 1.5 * HEX_SIZE_M) / AREA_SIZE_M),
    Math.floor((Math.sqrt(3) * (col / 2 + row) * HEX_SIZE_M) / AREA_SIZE_M),
  ];

  const runsPerArea = new Map<string, number>();
  for (const tile of tiles) {
    const key = areaOf(tile).join();
    runsPerArea.set(key, (runsPerArea.get(key) ?? 0) + tile[2]);
  }

  // Counted with the areas around it, because the grid can cut a neighbourhood in half.
  const runsAround = ([x, y]: [number, number]): number => {
    let runs = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) runs += runsPerArea.get([x + dx, y + dy].join()) ?? 0;
    }
    return runs;
  };

  let home: [number, number] | null = null;
  let mostRuns = 0;
  for (const key of runsPerArea.keys()) {
    const [x, y] = key.split(',').map(Number);
    const runs = runsAround([x, y]);
    if (runs > mostRuns) {
      mostRuns = runs;
      home = [x, y];
    }
  }
  if (!home) return [];

  const [homeX, homeY] = home;
  return tiles.filter((tile) => {
    const [x, y] = areaOf(tile);
    return Math.abs(x - homeX) <= 1 && Math.abs(y - homeY) <= 1;
  });
}

function mapHtml(tiles: HeatTile[]): string {
  const data = JSON.stringify({
    tiles: tiles.map(([col, row, runs]) => [col, row, getHeatOpacity(runs)]),
    home: getHomeTiles(tiles).map(([col, row]) => [col, row]),
    color: AuroraColors.zoneMine,
    hexSize: HEX_SIZE_M,
  });

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map { margin: 0; width: 100%; height: 100%; overflow: hidden; background: ${AuroraColors.mapBase}; }
    /* OSM has no dark tiles, so its light ones are inverted. */
    .leaflet-tile-pane { filter: invert(1) hue-rotate(180deg) brightness(0.85) contrast(0.95) saturate(0.15); }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    if (!window.L) {
      window.ReactNativeWebView.postMessage('failed');
    } else {
      var d = ${data};
      // Up to 3000 tiles: one canvas stays smooth where that many SVG shapes don't.
      var map = L.map('map', { zoomControl: false, attributionControl: false, preferCanvas: true });
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);

      // Same grid as hex_polygon() on the server.
      function hexRing(tile) {
        var cx = tile[0] * 1.5 * d.hexSize;
        var cy = Math.sqrt(3) * (tile[0] / 2 + tile[1]) * d.hexSize;
        return [0, 1, 2, 3, 4, 5].map(function (i) {
          var a = i * Math.PI / 3;
          return L.CRS.EPSG3857.unproject(L.point(cx + d.hexSize * Math.cos(a), cy + d.hexSize * Math.sin(a)));
        });
      }

      // The view comes first: a canvas can't draw on a map that isn't looking at anything yet.
      var bounds = L.latLngBounds([]);
      d.home.forEach(function (tile) { hexRing(tile).forEach(function (corner) { bounds.extend(corner); }); });
      map.fitBounds(bounds, { padding: [20, 20], maxZoom: 16 });

      d.tiles.forEach(function (tile) {
        L.polygon(hexRing(tile), {
          color: d.color, weight: 1, opacity: 0.35, fillColor: d.color, fillOpacity: tile[2], interactive: false
        }).addTo(map);
      });
    }
  </script>
</body>
</html>`;
}

interface RunHeatMapProps {
  /** At least one. Only the first value counts: the page is never rebuilt while it's open. */
  tiles: HeatTile[];
  /** The map itself couldn't be loaded, usually because the phone is offline. */
  onFailed: () => void;
}

export const RunHeatMap = memo(function RunHeatMap({ tiles, onFailed }: RunHeatMapProps) {
  const [source] = useState(() => ({ html: mapHtml(tiles) }));

  return (
    <WebView
      source={source}
      style={styles.map}
      onMessage={onFailed}
      scrollEnabled={false}
      originWhitelist={['*']}
      javaScriptEnabled
      domStorageEnabled
      cacheEnabled
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
    />
  );
});

const styles = StyleSheet.create({
  map: { flex: 1, backgroundColor: AuroraColors.mapBase },
});
