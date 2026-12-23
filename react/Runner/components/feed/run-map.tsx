import { memo, useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

import { AuroraColors } from '@/constants/theme';
import type { RunCard } from '@/services/supabase';
import { HEX_SIZE_M } from '@/services/territoryService';
import { DEFAULT_TRAIL_COLOR } from '@/services/trailColorService';

interface RunMapProps {
  card: RunCard;
  trailColor?: string | null;
  /** Lets the map be dragged and zoomed. */
  interactive?: boolean;
  /** Pixels at the top and bottom that something else covers, so the route is centered in what's left. */
  coveredTop?: number;
  coveredBottom?: number;
}

function mapHtml({ card, trailColor, interactive, coveredTop = 0, coveredBottom = 0 }: RunMapProps): string {
  // The color comes from another user's saved run, so it never goes into the page unchecked.
  const color = /^#[0-9a-f]{6}$/i.test(trailColor ?? '') ? trailColor : DEFAULT_TRAIL_COLOR;
  const data = JSON.stringify({
    route: card.route?.map(([lng, lat]) => [lat, lng]) ?? null,
    center: card.center && [card.center[1], card.center[0]],
    tiles: card.tiles,
    color,
    hexSize: HEX_SIZE_M,
    interactive: !!interactive,
    top: coveredTop,
    bottom: coveredBottom,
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
    var d = ${data};
    var on = d.interactive;
    var map = L.map('map', {
      zoomControl: on, attributionControl: false, dragging: on, touchZoom: on, doubleClickZoom: on,
      scrollWheelZoom: false, boxZoom: false, keyboard: false, fadeAnimation: false, zoomAnimation: on,
      // Whole zoom steps would leave a route at half the size it could be.
      zoomSnap: on ? 1 : 0
    });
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

    var bounds = L.latLngBounds([]);
    d.tiles.forEach(function (tile) {
      var hex = L.polygon(hexRing(tile), { color: d.color, weight: 1, opacity: 0.95, fillColor: d.color, fillOpacity: 0.38 });
      bounds.extend(hex.addTo(map).getBounds());
    });
    if (d.route) {
      // The tiles share the trail's color, so a white edge keeps the trail readable on top of them.
      L.polyline(d.route, { color: d.color, weight: 16, opacity: 0.3 }).addTo(map);
      L.polyline(d.route, { color: '#ffffff', weight: 8, opacity: 0.95 }).addTo(map);
      bounds.extend(L.polyline(d.route, { color: d.color, weight: 5, opacity: 1 }).addTo(map).getBounds());
    }
    if (bounds.isValid()) {
      map.fitBounds(bounds, { paddingTopLeft: [20, 20 + d.top], paddingBottomRight: [20, 20 + d.bottom], maxZoom: 17 });
    } else if (d.center) {
      map.setView(d.center, 13);
    }
  </script>
</body>
</html>`;
}

/** The real street map under a run, with its tiles and route drawn on top. */
export const RunMap = memo(function RunMap(props: RunMapProps) {
  // A new source reloads the page, and equal text keeps the old one.
  const html = mapHtml(props);
  const source = useMemo(() => ({ html }), [html]);

  return (
    <WebView
      source={source}
      style={styles.map}
      pointerEvents={props.interactive ? 'auto' : 'none'}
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
