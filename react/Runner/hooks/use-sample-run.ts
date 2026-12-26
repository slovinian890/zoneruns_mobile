import { useEffect, useState } from 'react';

import { formatDuration } from '@/components/run/run-row';
import { getCachedLocation } from '@/services/locationTask';
import { getCachedProgress } from '@/services/myProgress';
import { getRunCards } from '@/services/runCardsService';
import { crossedTiles, makeCardMap, type CardMap, type MapPoint } from '@/services/runCardMap';
import { formatPace } from '@/services/runProgress';
import { intervalToSeconds } from '@/services/runsService';

export interface SampleRun {
  distance: string;
  time: string;
  pace: string;
  /** "col,row" */
  crossed: string[];
  route: MapPoint[];
}

const LJUBLJANA: MapPoint = { latitude: 46.0514, longitude: 14.506 };
/** With less than this there is nothing to see on a map. */
const MIN_KM = 0.5;

/** For someone who hasn't run yet: a round of about 2 km near them. */
function makeUpRun(center: MapPoint): SampleRun {
  const perMeter = 1 / 111_320;
  const route = Array.from({ length: 73 }, (_, i) => {
    const angle = (i / 80) * 2 * Math.PI;
    const radius = 310 * (1 + 0.18 * Math.sin(3 * angle) + 0.1 * Math.cos(5 * angle));
    return {
      latitude: center.latitude + radius * Math.sin(angle) * perMeter,
      longitude: center.longitude + (radius * Math.cos(angle) * perMeter) / Math.cos((center.latitude * Math.PI) / 180),
    };
  });
  return { distance: '2.04', time: '11:26', pace: '5:36', crossed: crossedTiles(route), route };
}

async function loadSample(): Promise<SampleRun> {
  const latest = (await getCachedProgress())?.runs.find((run) => Number(run.distance_km) >= MIN_KM);
  const route = latest && (await getRunCards([latest.id]))[latest.id]?.route?.map(([longitude, latitude]) => ({ latitude, longitude }));
  const seconds = intervalToSeconds(latest?.duration ?? null);
  if (!latest || !route || route.length < 2 || !seconds) return makeUpRun((await getCachedLocation()) ?? LJUBLJANA);
  const km = Number(latest.distance_km);
  return { distance: km.toFixed(2), time: formatDuration(seconds), pace: formatPace(seconds / km), crossed: crossedTiles(route), route };
}

/** The runner's latest run, or a made-up one, to try a lock screen look on. Null until it has loaded. */
export function useSampleRun(isNeeded: boolean): SampleRun | null {
  const [sample, setSample] = useState<SampleRun | null>(null);
  useEffect(() => {
    if (!isNeeded) return;
    let isCurrent = true;
    loadSample()
      .catch(() => makeUpRun(LJUBLJANA))
      .then((loaded) => isCurrent && setSample(loaded));
    return () => {
      isCurrent = false;
    };
  }, [isNeeded]);
  return sample;
}

/** The map of that run, as the lock screen draws it. Null until it's there. */
export function useCardMap(sample: SampleRun | null, color: string): CardMap | null {
  const [map, setMap] = useState<CardMap | null>(null);
  useEffect(() => {
    if (!sample) return;
    let isCurrent = true;
    makeCardMap({ route: sample.route, crossed: sample.crossed, color })
      .then((made) => isCurrent && setMap(made))
      .catch(() => {});
    return () => {
      isCurrent = false;
    };
  }, [sample, color]);
  return map;
}
