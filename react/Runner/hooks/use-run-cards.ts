import { useCallback, useEffect, useRef, useState } from 'react';

import { getRunCards } from '@/services/runCardsService';
import type { RunCard } from '@/services/supabase';

/** The most the server answers for in one go. */
const BATCH = 50;

/** The routes and tiles of these runs, by run id. They arrive in batches, and a run that hasn't arrived is missing. */
export function useRunCards(runIds: string[]) {
  const [cards, setCards] = useState<Record<string, RunCard>>({});
  const asked = useRef(new Set<string>());
  const [round, setRound] = useState(0);

  const ids = runIds.join(',');
  useEffect(() => {
    const missing = ids.split(',').filter((id) => id && !asked.current.has(id));
    for (let i = 0; i < missing.length; i += BATCH) {
      const batch = missing.slice(i, i + BATCH);
      batch.forEach((id) => asked.current.add(id));
      getRunCards(batch).then((answer) => {
        // Not one of them: the server couldn't be reached. They may be asked for again.
        if (Object.keys(answer).length === 0) batch.forEach((id) => asked.current.delete(id));
        else setCards((known) => ({ ...known, ...answer }));
      });
    }
  }, [ids, round]);

  /** Asks for the runs again, because their tiles may have changed. */
  const forget = useCallback(() => {
    if (asked.current.size === 0) return;
    asked.current.clear();
    setRound((count) => count + 1);
  }, []);

  return { cards, forget };
}
