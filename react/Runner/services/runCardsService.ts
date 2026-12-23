import { supabase, type ReactionKind, type RouteData, type RunCard } from './supabase';

/** Matches the 200 m cut in get_run_cards() (migrations/040_run_cards.sql). */
const HIDDEN_END_M = 200;
/** Shorter than this and there's no route left worth showing once both ends are hidden. */
const MIN_SHOWN_RUN_M = 500;

type LngLat = [number, number];

const EARTH_RADIUS_M = 6371000;
const toRadians = (degrees: number) => (degrees * Math.PI) / 180;

function metersBetween([lng1, lat1]: LngLat, [lng2, lat2]: LngLat): number {
  const a =
    Math.sin(toRadians(lat2 - lat1) / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(toRadians(lng2 - lng1) / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.min(1, a)));
}

function routeLength(route: LngLat[]): number {
  return route.slice(1).reduce((sum, point, i) => sum + metersBetween(route[i], point), 0);
}

function dropStart(route: LngLat[], meters: number): LngLat[] {
  let left = meters;
  for (let i = 1; i < route.length; i++) {
    const [from, to] = [route[i - 1], route[i]];
    const step = metersBetween(from, to);
    if (step > left) {
      const t = left / step;
      return [[from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], ...route.slice(i)];
    }
    left -= step;
  }
  return [];
}

/** Cuts the first and last 200 m, so a post doesn't show where someone lives. Null when the run is too short for that. */
export function hideRouteEnds(route: LngLat[]): LngLat[] | null {
  if (routeLength(route) < MIN_SHOWN_RUN_M) return null;
  const withoutStart = dropStart(route, HIDDEN_END_M);
  return dropStart(withoutStart.reverse(), HIDDEN_END_M).reverse();
}

const roundToKm = (degrees: number) => Math.round(degrees * 100) / 100;

export function cardFromRoute(routeData: RouteData | null): RunCard {
  const route = (routeData?.coordinates ?? []).map((p): LngLat => [p.longitude, p.latitude]);
  return {
    route: hideRouteEnds(route),
    center: route.length > 0 ? [roundToKm(route[0][0]), roundToKm(route[0][1])] : null,
    tiles: [],
    captured: 0,
    weakened: 0,
    cleared: 0,
    rankRuns: null,
    groupName: null,
  };
}

/** Used only while the server can't build the cards: a map with hidden ends, but no tiles. */
async function getCardsFromRoutes(runIds: string[]): Promise<Record<string, RunCard>> {
  const { data, error } = await supabase.from('runs').select('id, route_data').in('id', runIds);
  if (error) {
    console.warn('getCardsFromRoutes error:', error.message);
    return {};
  }
  return Object.fromEntries((data ?? []).map((run) => [run.id, cardFromRoute(run.route_data)]));
}

/** What the feed shows for each run, by run id. */
export async function getRunCards(runIds: string[]): Promise<Record<string, RunCard>> {
  if (runIds.length === 0) return {};
  const { data, error } = await supabase.rpc('get_run_cards', { p_run_ids: runIds });
  if (error) {
    console.warn('getRunCards error:', error.message);
    return getCardsFromRoutes(runIds);
  }
  return Object.fromEntries(
    (data ?? []).map((row: any): [string, RunCard] => [
      row.run_id,
      {
        route: row.route,
        center: row.center,
        tiles: row.tiles ?? [],
        captured: row.captured_count,
        weakened: row.weakened_count,
        cleared: row.cleared_count,
        rankRuns: row.rank_runs,
        groupName: row.group_name,
      },
    ]),
  );
}

export interface PostReactions {
  /** Null while the server only knows plain likes; those all count as 'fire'. */
  counts: Partial<Record<ReactionKind, number>> | null;
  mine: ReactionKind | null;
  total: number;
}

/** The post's reactions after the current user taps `kind`: tapping your own takes it back, another one replaces it. */
export function applyReaction(before: PostReactions, kind: ReactionKind): PostReactions {
  const next = before.mine === kind ? null : kind;
  const counts = before.counts && { ...before.counts };
  if (counts && before.mine) counts[before.mine] = Math.max(0, (counts[before.mine] ?? 0) - 1);
  if (counts && next) counts[next] = (counts[next] ?? 0) + 1;
  return { counts, mine: next, total: Math.max(0, before.total + (next ? 1 : 0) - (before.mine ? 1 : 0)) };
}
