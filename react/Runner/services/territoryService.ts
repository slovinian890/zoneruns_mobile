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
  TileLevelDrop,
  TerritoryFeature,
  HexCell,
  HexHeatCell,
  FortifyHexResult,
  PlaceBountyResult,
  CancelBountyResult,
} from './supabase';
import { formatTiles, tilesFromArea } from './tiles';

export const LOOP_CLOSE_THRESHOLD_M = 40;
export const MIN_LOOP_AREA_M2 = 300;

/**
 * Captures a saved run's territory. Screens go through makeRunCompetitive
 * (services/competitiveRunService.ts), which also alerts the victims.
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

/** Groups the levels of just-weakened tiles into "level 5 → 4: 3 tiles" steps, strongest first. */
export function groupLevelDrops(levelsNow: number[]): TileLevelDrop[] {
  const tilesByLevel = new Map<number, number>();
  for (const level of levelsNow) tilesByLevel.set(level, (tilesByLevel.get(level) ?? 0) + 1);
  return [...tilesByLevel]
    .sort(([a], [b]) => b - a)
    .map(([level, tiles]) => ({ from: level + 1, to: level, tiles }));
}

/**
 * Which levels a run's weakened tiles dropped from. Only right straight after
 * the claim: a weakened tile keeps its owner but is stamped with this run's id,
 * and one hit is always one level, until another run touches it.
 */
export async function getWeakenedLevels(runId: string, runnerId: string): Promise<TileLevelDrop[] | undefined> {
  try {
    const { data, error } = await supabase
      .from('hex_claims')
      .select('level')
      .eq('run_id', runId)
      .neq('user_id', runnerId);
    if (error) {
      console.warn('getWeakenedLevels error:', error.message);
      return undefined;
    }
    return groupLevelDrops((data ?? []).map((tile) => tile.level));
  } catch (e) {
    console.warn('getWeakenedLevels exception:', e);
    return undefined;
  }
}

/**
 * What a finished claim tells the runner, in tiles. Shared by phone runs, runs from
 * the watch and the Competitive switch. Null means there's nothing worth saying:
 * the run stayed on the runner's own tiles, or an internal check stopped it.
 */
export function territoryResultMessage(
  result: ClaimTerritoryResult,
  requestedGhost: boolean,
): { title: string; message: string } | null {
  if (result.success) {
    const taken = result.claimed_hex_count ?? tilesFromArea(result.claimed_area_m2 ?? 0);
    const raised = result.leveled_up_hex_count ?? 0;
    const weakened = result.weakened_count ?? 0;
    const losers = result.stolen ?? [];
    const cleared = losers.reduce((total, loser) => total + (loser.zones_lost ?? 0), 0);
    if (taken + raised + weakened + cleared === 0) return null;

    const lines = [
      raised > 0 && `${formatTiles(raised)} of yours went up a level.`,
      weakened > 0 && `You weakened ${formatTiles(weakened)} of other runners.`,
      // Cleared tiles belong to nobody, so they're never part of the ones taken.
      cleared > 0 && `You cleared ${formatTiles(cleared)} from ${losers.length === 1 ? 'another runner' : `${losers.length} runners`}. Nobody owns ${cleared === 1 ? 'it' : 'them'} now.`,
      !!result.bounty_earned && `+${result.bounty_earned} coins from a bounty.`,
      taken > 0 && !!result.night_bonus && 'Night run: your new tiles start 2 levels higher.',
      requestedGhost && !result.ghost_active && 'You already used today’s ghost run, so others can see this one.',
    ].filter((line): line is string => !!line);
    return { title: taken > 0 ? `You took ${formatTiles(taken)}` : 'Your run counted', message: lines.join('\n') };
  }

  if (result.reason === 'daily_limit_reached') {
    return {
      title: 'No competitive runs left',
      message: "You've used all your competitive runs for that day. The limit resets at 00:00, and Premium has no limit.",
    };
  }

  if (result.reason === 'too_few_points') {
    return {
      title: 'This run can’t take tiles',
      message: 'The GPS didn’t record enough of it to tell where you ran.',
    };
  }

  // already_claimed / run_not_found / not_owner are internal guards that
  // shouldn't happen through normal use — nothing useful to tell the user.
  // too_old / duplicate / speed (imported-run-only reasons) are handled by
  // the review popup itself via its own disabled-choice copy before the
  // user can even press Post, so they shouldn't reach here either — but
  // if one ever does, falling through to "nothing to show" is the safe
  // choice over inventing new copy no one has reviewed.
  return null;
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

/** How much of the way back to the start is done, in whole steps. The last one is only for a closed loop. */
export function wayBackSteps(farthestM: number, metersToStart: number, isLoopClosed: boolean, steps: number): number {
  if (isLoopClosed) return steps;
  // Closer than this no loop can be closed yet, see isLoopReady.
  if (farthestM <= LOOP_CLOSE_THRESHOLD_M * 1.5) return 0;
  return Math.max(0, Math.min(steps - 1, Math.floor((1 - metersToStart / farthestM) * steps)));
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
 * Mirrors the server's is_hex_ally() (migrations/038_own_tiles_stay_friendly.sql)
 * exactly — "is this hex mine to heal/fortify": any hex you hold yourself,
 * whichever clan it was captured for, plus your active clan's. Used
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
  return ownerUserId === myUserId || (!!myGroupId && ownerGroupId === myGroupId);
}

// ── Hex grid / fortify / bounty RPCs ────────────────────────

export interface MapBounds {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

export const toBoundsArgs = ({ minLat, minLng, maxLat, maxLng }: MapBounds) => ({
  min_lat: minLat,
  min_lng: minLng,
  max_lat: maxLat,
  max_lng: maxLng,
});

/** The API never returns more rows than this for one request. */
const HEX_PAGE_SIZE = 1000;
/** get_hexes_in_bounds itself stops at 4000 hexes. */
const MAX_HEX_PAGES = 4;
/** The function also returns each tile's outline and the empty grid. The maps work those out themselves (components/map/map-page.ts). */
const TILE_COLUMNS =
  'hex_col, hex_row, user_id, username, trail_color, hex_skin, level, max_level, bounty_total, my_bounty, owner_group_id, group_name, group_color';

/**
 * The taken tiles in this part of the map, the runner's own first. Null when
 * they couldn't be loaded, so the map can keep what it already shows.
 */
export async function getTilesInBounds(bounds: MapBounds): Promise<HexCell[] | null> {
  try {
    const rows: any[] = [];
    for (let page = 0; page < MAX_HEX_PAGES; page++) {
      const from = page * HEX_PAGE_SIZE;
      const { data, error } = await supabase
        .rpc('get_hexes_in_bounds', toBoundsArgs(bounds))
        .select(TILE_COLUMNS)
        .not('user_id', 'is', null)
        .range(from, from + HEX_PAGE_SIZE - 1);

      if (error) {
        console.warn('getTilesInBounds error:', error.message);
        if (page === 0) return null;
        break; // keep the pages that did arrive: the runner's own tiles are in the first
      }
      // Without generated types, the client can't tell that this function returns rows.
      const pageRows = (data ?? []) as any[];
      rows.push(...pageRows);
      if (pageRows.length < HEX_PAGE_SIZE) break;
    }

    return rows.map((row: any) => ({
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
    }));
  } catch (e) {
    console.warn('getTilesInBounds exception:', e);
    return null;
  }
}

/** Whose land it is: a group's, or one runner's own. */
export type LandId = Pick<HexCell, 'userId' | 'ownerGroupId'>;

/** How many tiles this land has everywhere, not just in view. Null when it couldn't be counted. */
export async function countLandTiles({ userId, ownerGroupId }: LandId): Promise<number | null> {
  try {
    const tiles = supabase.from('hex_claims').select('hex_col', { count: 'exact', head: true });
    const { count, error } = await (ownerGroupId
      ? tiles.eq('owner_group_id', ownerGroupId)
      : tiles.eq('user_id', userId).is('owner_group_id', null));
    return error ? null : count;
  } catch {
    return null;
  }
}

/**
 * Premium-only "hot zones" overlay — how often each claimed hex in view has
 * been weakened/stolen in the last `hours` (default 24). Resolves to an
 * empty array for non-premium callers (the RPC itself gates it — see
 * migrations/023_premium_subscription.sql) rather than an error, so callers
 * don't need to check premium status themselves before fetching.
 */
export async function getHexHeatInBounds(bounds: MapBounds, hours: number = 24): Promise<HexHeatCell[]> {
  try {
    const { data, error } = await supabase
      .rpc('get_hex_heat_in_bounds', { ...toBoundsArgs(bounds), p_hours: hours })
      .select('hex_col, hex_row, flip_count');

    if (error) {
      console.warn('getHexHeatInBounds error:', error.message);
      return [];
    }

    return ((data ?? []) as any[]).map((row) => ({
      hexCol: row.hex_col,
      hexRow: row.hex_row,
      flipCount: Number(row.flip_count) || 0,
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

/** place_bounty() refuses more hexes than this in one go. */
export const MAX_BOUNTY_HEXES = 20;

/** Adds a hex to the ones picked for a bounty, or takes it out if it's already there. */
export function toggleBountyHex(selected: HexCellId[], hex: HexCellId): HexCellId[] {
  const key = hexCellKey(hex);
  const others = selected.filter((h) => hexCellKey(h) !== key);
  if (others.length < selected.length) return others;
  return selected.length < MAX_BOUNTY_HEXES ? [...selected, hex] : selected;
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
