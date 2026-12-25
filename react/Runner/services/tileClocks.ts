/**
 * Tiles nobody runs over lose a level a day once their days are up. The server
 * keeps the time and takes the levels (supabase/migrations/053_tiles_fade.sql).
 */
import { supabase } from '@/services/supabase';
import { toBoundsArgs, type MapBounds } from '@/services/territoryService';

/** How many days a tile keeps its level without a run. Mirrors tile_fades_at(). */
export const TILE_DAYS = { free: 10, premium: 20 };

/** Column, row, and the hours until it loses its next level. */
export type TileClock = [col: number, row: number, hours: number];

/**
 * With bounds: everybody's tiles there. Without: your own and those of the group
 * you run for, wherever they are. Null when they couldn't be loaded.
 */
export async function getTileClocks(bounds?: MapBounds): Promise<TileClock[] | null> {
  try {
    const { data, error } = await (bounds
      ? supabase.rpc('get_tile_clocks_in_bounds', toBoundsArgs(bounds))
      : supabase.rpc('get_tile_clocks'));
    if (error) {
      console.warn('getTileClocks error:', error.message);
      return null;
    }
    return data as TileClock[];
  } catch (e) {
    console.warn('getTileClocks exception:', e);
    return null;
  }
}

export type Urgency = 'calm' | 'soon' | 'now';

/** Under a day it's nearly gone, or already losing a level every day. */
export function urgencyOf(hours: number): Urgency {
  if (hours < 24) return 'now';
  return hours <= 3 * 24 ? 'soon' : 'calm';
}

/** "7 days", and hours on the last day. */
export function formatTimeLeft(hours: number): string {
  if (hours >= 24) {
    const days = Math.ceil(hours / 24);
    return days === 1 ? '1 day' : `${days} days`;
  }
  // The server looks once an hour, so a tile whose time is up can still have to wait that long.
  return hours <= 1 ? '1 hour' : `${hours} hours`;
}

/** The same, for writing on a tile: "7 d" or "5 h". */
export function formatTimeLeftShort(hours: number): string {
  return hours >= 24 ? `${Math.ceil(hours / 24)} d` : `${Math.max(1, hours)} h`;
}
