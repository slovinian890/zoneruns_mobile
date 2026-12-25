import { useCallback, useEffect, useRef, useState } from 'react';

import { keepSame } from '@/services/keepSame';
import { getCachedJSON, setCachedJSON } from '@/services/localCache';
import type { HexCell } from '@/services/supabase';
import { getTilesInBounds, type MapBounds } from '@/services/territoryService';

const CACHE_KEY = 'map_tiles';

/** Half a screen more on every side, so a small move doesn't need new tiles. */
export function widen({ minLat, minLng, maxLat, maxLng }: MapBounds): MapBounds {
  const lat = (maxLat - minLat) / 2;
  const lng = (maxLng - minLng) / 2;
  return { minLat: minLat - lat, minLng: minLng - lng, maxLat: maxLat + lat, maxLng: maxLng + lng };
}

export const contains = (outer: MapBounds, inner: MapBounds): boolean =>
  outer.minLat <= inner.minLat &&
  outer.minLng <= inner.minLng &&
  outer.maxLat >= inner.maxLat &&
  outer.maxLng >= inner.maxLng;

/**
 * The taken tiles around what the map shows. Starts with the ones from last time.
 * Tiles older than `maxAgeMs` are asked for again the next time the map moves.
 */
export function useMapTiles({ maxAgeMs = 60_000 } = {}) {
  const [tiles, setTiles] = useState<HexCell[]>([]);
  const [area, setArea] = useState<MapBounds | null>(null);
  const view = useRef<MapBounds | null>(null);
  const loaded = useRef<{ area: MapBounds; at: number } | null>(null);
  const latestLoad = useRef(0);

  useEffect(() => {
    getCachedJSON<HexCell[]>(CACHE_KEY).then((cached) => {
      if (cached && !loaded.current) setTiles(cached);
    });
  }, []);

  /** Loads the tiles in view again, for after something changed them. */
  const reload = useCallback(async () => {
    if (!view.current) return;
    const thisLoad = ++latestLoad.current;
    const newArea = widen(view.current);
    const before = loaded.current;
    // Counts as loaded from the start: the map reports its place every second during a run.
    loaded.current = { area: newArea, at: Date.now() };
    const answer = await getTilesInBounds(newArea);
    if (thisLoad !== latestLoad.current) return;
    if (!answer) {
      loaded.current = before;
      return;
    }
    // Mostly the same tiles as before, and then the map has nothing to paint again.
    setTiles((shown) => keepSame(shown, answer));
    setArea(newArea);
    setCachedJSON(CACHE_KEY, answer);
  }, []);

  const showArea = useCallback(
    (bounds: MapBounds) => {
      view.current = bounds;
      const last = loaded.current;
      if (last && contains(last.area, bounds) && Date.now() - last.at < maxAgeMs) return;
      void reload();
    },
    [reload, maxAgeMs],
  );

  /** `area` is what the tiles were loaded for: a new object after every load, null before the first. */
  return { tiles, area, view, showArea, reload };
}
