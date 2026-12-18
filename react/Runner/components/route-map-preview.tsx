import { useCallback, useState } from 'react';
import { StyleSheet, View, Image, Text, LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Polygon, Polyline } from 'react-native-svg';

import { AuroraColors } from '@/constants/theme';
import { RouteData } from '@/services/supabase';
import { isLoopReady } from '@/services/territoryService';

interface RouteMapPreviewProps {
  route: RouteData;
  trailColor?: string;
  height?: number;
  /**
   * Whether this run actually closed a loop and claimed territory. When
   * known (e.g. the post-run screen has the real claim result), pass it
   * explicitly. When omitted (e.g. the run history list, which has no claim
   * result handy), it falls back to the same closed-loop geometry check the
   * server uses (`isLoopReady`) so the shown shape still matches reality.
   */
  claimed?: boolean;
}

const TILE_SIZE = 256;

// Esri's public basemap tile service -- genuinely keyless (confirmed live;
// two earlier attempts weren't: CARTO's basemaps.cartocdn.com now serves a
// watermark placeholder without an API key despite being commonly cited as
// free, and raw tile.openstreetmap.org actively 403-blocked this app's own
// test requests within minutes per their anti-automation policy). Tried
// World_Dark_Gray_Base first for theme match, but its "Base" layer is
// deliberately near-featureless (meant to be paired with a separate
// reference/labels layer) -- useless for actually showing the streets a run
// crossed. World_Street_Map is the detailed, labeled one; it's light, not
// dark, but showing the real area wins over matching the app's theme.
// NOTE: Esri's tile path is {z}/{y}/{x} -- y and x are swapped versus the
// standard XYZ scheme every other provider here uses.
const tileUrl = (z: number, x: number, y: number) =>
  `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${y}/${x}`;

function lon2x(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * 2 ** zoom;
}
function lat2y(lat: number, zoom: number): number {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * TILE_SIZE * 2 ** zoom;
}

// Highest zoom (sharpest) at which the route's padded bounding box still
// fits inside a viewportSize square, so the whole run is visible without
// being pinned edge-to-edge.
function fitZoom(minLat: number, minLon: number, maxLat: number, maxLon: number, viewportSize: number): number {
  const FILL = 0.72;
  for (let z = 18; z >= 3; z--) {
    const w = Math.abs(lon2x(maxLon, z) - lon2x(minLon, z));
    const h = Math.abs(lat2y(minLat, z) - lat2y(maxLat, z));
    if (w <= viewportSize * FILL && h <= viewportSize * FILL) return z;
  }
  return 3;
}

export function RouteMapPreview({ route, trailColor, height = 160, claimed }: RouteMapPreviewProps) {
  // Tiles can only be chosen once the container's actual rendered pixel
  // size is known (it's width: '100%' of whatever parent), same pattern as
  // useExportResolution's ViewShot sizing elsewhere in this app.
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height: h } = e.nativeEvent.layout;
    setSize((prev) => (prev && prev.width === width && prev.height === h ? prev : { width, height: h }));
  }, []);

  const coords = route.coordinates ?? [];
  const lineColor = trailColor || route.trailColor || AuroraColors.primary;
  const isClaimed = claimed ?? isLoopReady(coords);

  const tiles: { key: string; uri: string; left: number; top: number }[] = [];
  let routePoints = '';
  let startPt: { x: number; y: number } | null = null;
  let endPt: { x: number; y: number } | null = null;

  if (size && coords.length > 1) {
    const lats = coords.map((c) => c.latitude);
    const lons = coords.map((c) => c.longitude);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLon = Math.min(...lons);
    const maxLon = Math.max(...lons);

    // A near-stationary run (minimal spread) would otherwise demand an
    // absurd max zoom -- pad the box by a fixed margin so there's always a
    // sensible amount of surrounding street visible.
    const PAD_DEG = 0.0007; // ~75m
    const z = fitZoom(minLat - PAD_DEG, minLon - PAD_DEG, maxLat + PAD_DEG, maxLon + PAD_DEG, Math.max(size.width, size.height));

    const centerPx = lon2x((minLon + maxLon) / 2, z);
    const centerPy = lat2y((minLat + maxLat) / 2, z);
    const viewMinX = centerPx - size.width / 2;
    const viewMinY = centerPy - size.height / 2;

    const worldTiles = 2 ** z;
    const tileXMin = Math.floor(viewMinX / TILE_SIZE);
    const tileXMax = Math.floor((viewMinX + size.width) / TILE_SIZE);
    const tileYMin = Math.floor(viewMinY / TILE_SIZE);
    const tileYMax = Math.floor((viewMinY + size.height) / TILE_SIZE);

    for (let tx = tileXMin; tx <= tileXMax; tx++) {
      for (let ty = tileYMin; ty <= tileYMax; ty++) {
        if (ty < 0 || ty >= worldTiles) continue;
        const wrappedX = ((tx % worldTiles) + worldTiles) % worldTiles;
        tiles.push({
          key: `${z}-${tx}-${ty}`,
          uri: tileUrl(z, wrappedX, ty),
          left: tx * TILE_SIZE - viewMinX,
          top: ty * TILE_SIZE - viewMinY,
        });
      }
    }

    const toScreen = (lat: number, lon: number) => ({ x: lon2x(lon, z) - viewMinX, y: lat2y(lat, z) - viewMinY });
    routePoints = coords.map((c) => { const p = toScreen(c.latitude, c.longitude); return `${p.x},${p.y}`; }).join(' ');
    startPt = toScreen(coords[0].latitude, coords[0].longitude);
    endPt = toScreen(coords[coords.length - 1].latitude, coords[coords.length - 1].longitude);
  }

  return (
    <View style={[styles.container, { height }]} onLayout={onLayout}>
      {size && (
        <>
          {tiles.map((t) => (
            <Image
              key={t.key}
              source={{ uri: t.uri }}
              style={{ position: 'absolute', left: t.left, top: t.top, width: TILE_SIZE, height: TILE_SIZE }}
            />
          ))}
          <Svg width={size.width} height={size.height} style={StyleSheet.absoluteFillObject}>
            {!!routePoints && isClaimed && (
              <Polygon points={routePoints} fill={lineColor} fillOpacity={0.28} stroke={lineColor} strokeWidth={2} strokeOpacity={0.8} />
            )}
            {!!routePoints && (
              <>
                <Polyline points={routePoints} fill="none" stroke={lineColor} strokeWidth={6} strokeOpacity={0.3} strokeLinecap="round" strokeLinejoin="round" />
                <Polyline points={routePoints} fill="none" stroke={lineColor} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
              </>
            )}
            {startPt && <Circle cx={startPt.x} cy={startPt.y} r={5} fill="#4CAF50" stroke="#fff" strokeWidth={2} />}
            {endPt && <Circle cx={endPt.x} cy={endPt.y} r={5} fill={AuroraColors.text} stroke={lineColor} strokeWidth={3} />}
          </Svg>
          <View style={styles.attribution} pointerEvents="none">
            <Text style={styles.attributionText}>© Esri</Text>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: AuroraColors.mapBase,
  },
  attribution: {
    position: 'absolute',
    bottom: 2,
    right: 4,
    paddingHorizontal: 4,
    borderRadius: 3,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  attributionText: {
    fontSize: 7,
    color: 'rgba(255,255,255,0.6)',
  },
});
