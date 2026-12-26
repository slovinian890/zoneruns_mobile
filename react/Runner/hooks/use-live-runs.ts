import { useEffect, useState, type RefObject } from 'react';
import { AppState } from 'react-native';

import { keepSame } from '@/services/keepSame';
import { getLiveRuns, type LiveRun } from '@/services/liveTiles';
import { latLngToHexCell, type MapBounds } from '@/services/territoryService';

/** A new tile shows up at most this much later. A runner needs about 20 seconds for one. */
const ASK_EVERY_MS = 3_000;

/** Who is running now, asked again and again while `isWatching`. `runs` is null until the first answer. */
export function useLiveRuns(isWatching: boolean, view: RefObject<MapBounds | null>) {
  const [runs, setRuns] = useState<LiveRun[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);

  useEffect(() => {
    if (!isWatching) return;
    let isOver = false;
    let next: ReturnType<typeof setTimeout>;

    const ask = async () => {
      const bounds = view.current;
      if (bounds && AppState.currentState !== 'background') {
        const middle = latLngToHexCell((bounds.minLat + bounds.maxLat) / 2, (bounds.minLng + bounds.maxLng) / 2);
        const answer = await getLiveRuns(middle);
        if (isOver) return;
        setHasFailed(!answer);
        if (answer) setRuns((shown) => keepSame(shown, answer));
      }
      next = setTimeout(ask, ASK_EVERY_MS);
    };
    void ask();

    return () => {
      isOver = true;
      clearTimeout(next);
    };
  }, [isWatching, view]);

  return { runs, hasFailed };
}
