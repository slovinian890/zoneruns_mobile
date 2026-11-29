/**
 * Territory Service – closed-loop polygon capture.
 *
 * When a run's path returns close to its own starting point, the server
 * (see supabase/migrations) turns the loop into a real polygon, merges it
 * into the runner's owned MultiPolygon, and subtracts it from any other
 * runner's territory it overlaps — a piece if the loop only cuts into their
 * land, all of it if the loop fully encloses it.
 *
 * All geometry math happens in Postgres/PostGIS. This file just calls the
 * RPCs and shapes the results for the map + UI.
 */

import {
  supabase,
  ClaimTerritoryResult,
  TerritoryFeature,
  HexCell,
  HexHeatCell,
  FortifyHexResult,
  PlaceBountyResult,
  CancelBountyResult,
} from './supabase';

export const LOOP_CLOSE_THRESHOLD_M = 40;
export const MIN_LOOP_AREA_M2 = 300;

/**
 * Call right after a run is saved. Turns the run's route into a claimed
 * polygon if (and only if) the path closes a loop near its own start.
 * `placeLabel` (best-effort reverse-geocoded, e.g. "Tivoli Park") rides
 * along into any attack_notifications rows this claim generates, so a
 * victim's push alert can say "near X" instead of just a bare area.
 */
export async function claimTerritoryFromRun(runId: string, placeLabel?: string | null): Promise<ClaimTerritoryResult> {
  try {
    const { data, error } = await supabase.rpc('claim_territory_from_run', {
      p_run_id: runId,
      p_place_label: placeLabel ?? null,
    });
    if (error) {
      console.warn('claimTerritoryFromRun error:', error.message);
      return { success: false };
    }
    return (data as ClaimTerritoryResult) ?? { success: false };
  } catch (e) {
    console.warn('claimTerritoryFromRun exception:', e);
    return { success: false };
  }
}

/**
 * Fetch every runner's claimed territory that intersects the given map
 * bounds, clipped to those bounds server-side to keep payloads small.
 */
export async function getTerritoriesInBounds(
  minLat: number,
  minLng: number,
  maxLat: number,
  maxLng: number,
): Promise<TerritoryFeature[]> {
  try {
    const { data, error } = await supabase.rpc('get_territories_in_bounds', {
      min_lat: minLat,
      min_lng: minLng,
      max_lat: maxLat,
      max_lng: maxLng,
    });

    if (error) {
      console.warn('getTerritoriesInBounds error:', error.message);
      return [];
    }

    return (data ?? [])
      .filter((row: any) => !!row.geojson)
      .map((row: any) => ({
        user_id: row.user_id,
        username: row.username,
        display_name: row.display_name,
        trail_color: row.trail_color ?? '#4FC3F7',
        area_m2: Number(row.area_m2) || 0,
        geojson: JSON.parse(row.geojson),
      }));
  } catch (e) {
    console.warn('getTerritoriesInBounds exception:', e);
    return [];
  }
}

/** Current user's total claimed area + hex tile count, for the Profile stats grid. */
export async function getMyTerritoryStats(): Promise<{ areaM2: number; hexCount: number }> {
  try {
    const { data, error } = await supabase.rpc('get_my_territory_stats');
    if (error || !data) return { areaM2: 0, hexCount: 0 };
    return { areaM2: Number((data as any).area_m2) || 0, hexCount: Number((data as any).hex_count) || 0 };
  } catch {
    return { areaM2: 0, hexCount: 0 };
  }
}

/** Human-friendly area: m² under 10,000, km² above. */
export function formatArea(areaM2: number): string {
  if (areaM2 >= 10000) return `${(areaM2 / 1_000_000).toFixed(2)} km²`;
  return `${Math.round(areaM2).toLocaleString()} m²`;
}

// ── Haversine, used for the live "loop ready" hint while running ──
export function distanceMeters(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
): number {
  const R = 6371000;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLng = ((b.longitude - a.longitude) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.latitude * Math.PI) / 180) * Math.cos((b.latitude * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

export interface ProjectedPoint {
  x: number;
  y: number;
}

/**
 * Projects real lat/lng coordinates into a flat width×height box — the same
 * simple equirectangular (min/max bounding box) projection used by both
 * hex-territory-preview.tsx and the replay screen, so a run's drawn path
 * and its filled polygon always land in the exact same spots pixel-for-
 * pixel, regardless of which screen is doing the drawing.
 */
export function projectRoute(
  coords: Array<{ latitude: number; longitude: number }>,
  width: number,
  height: number,
  padding = 28,
): ProjectedPoint[] {
  if (coords.length < 2) return [];

  const lats = coords.map((c) => c.latitude);
  const lngs = coords.map((c) => c.longitude);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const spanLat = maxLat - minLat || 1;
  const spanLng = maxLng - minLng || 1;
  const scale = Math.min((width - padding * 2) / spanLng, (height - padding * 2) / spanLat);
  const offX = (width - spanLng * scale) / 2;
  const offY = (height - spanLat * scale) / 2;

  return coords.map((c) => ({
    x: offX + (c.longitude - minLng) * scale,
    y: height - (offY + (c.latitude - minLat) * scale), // flip: lat up = y down
  }));
}

/**
 * True once the live route has gone far enough out AND the current point
 * has come back close enough to the start to be claimable as a loop.
 * Mirrors the server-side rule so the UI can hint at it in real time.
 */
export function isLoopReady(route: Array<{ latitude: number; longitude: number }>): boolean {
  if (route.length < 8) return false;
  const start = route[0];
  const current = route[route.length - 1];
  const gap = distanceMeters(start, current);
  if (gap > LOOP_CLOSE_THRESHOLD_M) return false;

  // Require the runner to have actually gone somewhere, not just jittered
  // in place — find how far the path strayed from the start at its peak.
  let maxOut = 0;
  for (const pt of route) {
    const d = distanceMeters(start, pt);
    if (d > maxOut) maxOut = d;
  }
  return maxOut > LOOP_CLOSE_THRESHOLD_M * 1.5;
}

// ── Hex grid math ────────────────────────────────────────────
// Mirrors hex_polygon()/hex_size_m() (supabase/migrations/012_hex_defense_levels.sql)
// so the client can tell which hex a GPS point falls in without a round
// trip — used to paint the live run trail as crossed hexagons, and to turn
// a map tap into a (col,row) for fortify/bounty. Keep in sync if the server
// formulas ever change.

export const HEX_SIZE_M = 43.2;

const EARTH_RADIUS_M = 6378137;

export interface HexCellId {
  col: number;
  row: number;
}

/** Spherical Web Mercator (EPSG:3857) forward projection, in meters. */
function lngLatToMercator(lat: number, lng: number): { x: number; y: number } {
  const x = ((lng * Math.PI) / 180) * EARTH_RADIUS_M;
  const y = Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) * EARTH_RADIUS_M;
  return { x, y };
}

/** Standard axial hex "round to nearest cell" (cube-coordinate rounding). */
function hexRound(q: number, r: number): HexCellId {
  const s = -q - r;
  let rq = Math.round(q);
  let rr = Math.round(r);
  const rs = Math.round(s);
  const qDiff = Math.abs(rq - q);
  const rDiff = Math.abs(rr - r);
  const sDiff = Math.abs(rs - s);
  if (qDiff > rDiff && qDiff > sDiff) {
    rq = -rr - rs;
  } else if (rDiff > sDiff) {
    rr = -rq - rs;
  }
  return { col: rq, row: rr };
}

/** Which hex cell (col,row) a lat/lng point falls in. */
export function latLngToHexCell(lat: number, lng: number): HexCellId {
  const { x, y } = lngLatToMercator(lat, lng);
  const q = ((2 / 3) * x) / HEX_SIZE_M;
  const axialR = y / (HEX_SIZE_M * Math.sqrt(3)) - q / 2;
  return hexRound(q, axialR);
}

export function hexCellKey(cell: HexCellId): string {
  return `${cell.col},${cell.row}`;
}

/**
 * Mirrors the server's is_hex_ally() (migrations/017_clan_hex_warfare.sql)
 * exactly — "is this hex mine to heal/fortify" from the viewer's current
 * side (their active clan if they have one, else themselves). Used
 * client-side only for display (map highlight, action-modal framing); the
 * server re-checks this for real on every claim/fortify/bounty call.
 */
export function isHexAlly(
  ownerUserId: string | null,
  ownerGroupId: string | null,
  myUserId: string | null,
  myGroupId: string | null,
): boolean {
  if (!ownerUserId || !myUserId) return false;
  if (myGroupId && ownerGroupId) return ownerGroupId === myGroupId;
  if (!myGroupId && !ownerGroupId) return ownerUserId === myUserId;
  if (myGroupId && !ownerGroupId) return ownerUserId === myUserId;
  return false;
}

// ── Hex grid / fortify / bounty RPCs ────────────────────────

/**
 * Every hex (claimed or neutral) in the given map bounds, with owner,
 * defense level, and bounty totals — the data behind the tappable "battle
 * map" view (see components/hex-battle-map.tsx).
 */
export async function getHexesInBounds(
  minLat: number,
  minLng: number,
  maxLat: number,
  maxLng: number,
): Promise<HexCell[]> {
  try {
    const { data, error } = await supabase.rpc('get_hexes_in_bounds', {
      min_lat: minLat,
      min_lng: minLng,
      max_lat: maxLat,
      max_lng: maxLng,
    });

    if (error) {
      console.warn('getHexesInBounds error:', error.message);
      return [];
    }

    return (data ?? [])
      .filter((row: any) => !!row.geojson)
      .map((row: any) => ({
        hexCol: row.hex_col,
        hexRow: row.hex_row,
        userId: row.user_id,
        username: row.username,
        trailColor: row.trail_color,
        hexSkin: row.hex_skin,
        level: row.level,
        maxLevel: row.max_level,
        bountyTotal: Number(row.bounty_total) || 0,
        myBounty: Number(row.my_bounty) || 0,
        ownerGroupId: row.owner_group_id,
        groupName: row.group_name,
        groupColor: row.group_color,
        geojson: JSON.parse(row.geojson),
      }));
  } catch (e) {
    console.warn('getHexesInBounds exception:', e);
    return [];
  }
}

/**
 * Premium-only "hot zones" overlay — how often each claimed hex in view has
 * been weakened/stolen in the last `hours` (default 24). Resolves to an
 * empty array for non-premium callers (the RPC itself gates it — see
 * migrations/023_premium_subscription.sql) rather than an error, so callers
 * don't need to check premium status themselves before fetching.
 */
export async function getHexHeatInBounds(
  minLat: number,
  minLng: number,
  maxLat: number,
  maxLng: number,
  hours: number = 24,
): Promise<HexHeatCell[]> {
  try {
    const { data, error } = await supabase.rpc('get_hex_heat_in_bounds', {
      min_lat: minLat,
      min_lng: minLng,
      max_lat: maxLat,
      max_lng: maxLng,
      p_hours: hours,
    });

    if (error) {
      console.warn('getHexHeatInBounds error:', error.message);
      return [];
    }

    return (data ?? [])
      .filter((row: any) => !!row.geojson)
      .map((row: any) => ({
        hexCol: row.hex_col,
        hexRow: row.hex_row,
        flipCount: Number(row.flip_count) || 0,
        geojson: JSON.parse(row.geojson),
      }));
  } catch (e) {
    console.warn('getHexHeatInBounds exception:', e);
    return [];
  }
}

/** Mirrors fortify_hex()'s cost CASE — keep in sync. Null once already at the level-5 ceiling. */
export const MAX_HEX_LEVEL = 10;

export function fortifyNextCost(maxLevel: number): number | null {
  const costs: Record<number, number> = { 3: 15, 4: 30, 5: 60, 6: 120, 7: 240, 8: 480, 9: 960, 10: 1920 };
  return costs[maxLevel + 1] ?? null;
}

/** Spend coins to raise a hex you own's defense ceiling by one level (max 5), healing it to full in the same move. */
export async function fortifyHex(hexCol: number, hexRow: number): Promise<FortifyHexResult> {
  try {
    const { data, error } = await supabase.rpc('fortify_hex', { p_hex_col: hexCol, p_hex_row: hexRow });
    if (error) {
      console.warn('fortifyHex error:', error.message);
      return { success: false };
    }
    return (data as FortifyHexResult) ?? { success: false };
  } catch (e) {
    console.warn('fortifyHex exception:', e);
    return { success: false };
  }
}

/**
 * Escrow `totalAmount` coins split evenly across `hexes` (all must belong
 * to someone else) as a reward for whoever lands the hit that finishes
 * each one off. Paid out automatically — see claim_territory_from_run.
 */
export async function placeBounty(hexes: HexCellId[], totalAmount: number): Promise<PlaceBountyResult> {
  try {
    const { data, error } = await supabase.rpc('place_bounty', {
      p_hexes: hexes.map((h) => ({ col: h.col, row: h.row })),
      p_total_amount: totalAmount,
    });
    if (error) {
      console.warn('placeBounty error:', error.message);
      return { success: false };
    }
    return (data as PlaceBountyResult) ?? { success: false };
  } catch (e) {
    console.warn('placeBounty exception:', e);
    return { success: false };
  }
}

/** Refunds every active bounty the current user placed on one hex. */
export async function cancelMyBounty(hexCol: number, hexRow: number): Promise<CancelBountyResult> {
  try {
    const { data, error } = await supabase.rpc('cancel_my_bounty', { p_hex_col: hexCol, p_hex_row: hexRow });
    if (error) {
      console.warn('cancelMyBounty error:', error.message);
      return { success: false };
    }
    return (data as CancelBountyResult) ?? { success: false };
  } catch (e) {
    console.warn('cancelMyBounty exception:', e);
    return { success: false };
  }
}
