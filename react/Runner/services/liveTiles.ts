/**
 * Runs that others can watch: the runner's phone sends every new tile, and with
 * Premium the Map tab shows them. Who may watch whom is decided by the
 * server (supabase/migrations/058_live_runs.sql).
 */
import * as Crypto from 'expo-crypto';

import type { LiveAudience } from '@/services/liveAudience';
import { supabase } from '@/services/supabase';
import { distanceMeters, latLngToHexCell, type HexCellId } from '@/services/territoryService';

/** Most people start at home, so tiles this close to the start never leave the phone. */
const HIDDEN_START_M = 200;
/** The server takes no more at once. */
const MAX_TILES_AT_ONCE = 100;

interface Point {
  latitude: number;
  longitude: number;
}

export interface LiveShare {
  /** The runner entered a tile they weren't in before. */
  cross: (point: Point, start: Point) => void;
  stop: () => Promise<void>;
}

/** Never throws and never waits: a run must go on the same when nobody can watch it. */
export function shareLiveRun(audience: Exclude<LiveAudience, 'off'>): LiveShare {
  const runKey = Crypto.randomUUID();
  let waiting: [col: number, row: number][] = [];
  let sending: Promise<void> | null = null;
  let isStopped = false;

  const sendAll = async () => {
    while (waiting.length > 0 && !isStopped) {
      const batch = waiting.slice(0, MAX_TILES_AT_ONCE);
      const { error } = await supabase.rpc('share_live_tiles', { p_run_key: runKey, p_audience: audience, p_tiles: batch });
      // They go along with the next tile.
      if (error) throw error;
      waiting = waiting.slice(batch.length);
    }
  };

  const send = () => {
    sending ??= sendAll()
      .catch((e) => console.warn('Sharing live tiles failed:', e?.message ?? e))
      .then(() => {
        sending = null;
      });
  };

  return {
    cross(point, start) {
      if (isStopped || distanceMeters(point, start) < HIDDEN_START_M) return;
      const { col, row } = latLngToHexCell(point.latitude, point.longitude);
      waiting.push([col, row]);
      send();
    },
    async stop() {
      isStopped = true;
      // A tile that arrives after the run was deleted would bring it back.
      await sending;
      try {
        const { error } = await supabase.rpc('stop_live_run');
        if (error) console.warn('stop_live_run error:', error.message);
      } catch (e) {
        console.warn('stop_live_run exception:', e);
      }
    },
  };
}

export interface LiveRun {
  userId: string;
  name: string;
  avatarUrl: string | null;
  color: string | null;
  /** In the order in which they were crossed. */
  tiles: [col: number, row: number][];
}

/** Everyone you may watch now, friends first and then the closest to `near`. Null when they couldn't be loaded. */
export async function getLiveRuns(near: HexCellId): Promise<LiveRun[] | null> {
  try {
    const { data, error } = await supabase.rpc('get_live_runs', { p_col: near.col, p_row: near.row });
    if (error || !data?.success) {
      console.warn('getLiveRuns error:', error?.message ?? data?.reason);
      return null;
    }
    return (data.runs as any[]).map((run) => ({
      userId: run.user_id,
      name: run.name,
      avatarUrl: run.avatar_url,
      color: run.color,
      tiles: run.tiles,
    }));
  } catch (e) {
    console.warn('getLiveRuns exception:', e);
    return null;
  }
}
