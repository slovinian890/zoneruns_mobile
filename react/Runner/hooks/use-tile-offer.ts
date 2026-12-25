import { useEffect, useState } from 'react';

import type { HexCellId } from '@/services/territoryService';
import { getTileOffer, type TileOfferAnswer } from '@/services/tileShop';

/** What the server says about buying these tiles. Null while it's asked. */
export function useTileOffer(tiles: HexCellId[], isPremium: boolean): TileOfferAnswer | null {
  const [latest, setLatest] = useState<{ tiles: HexCellId[]; answer: TileOfferAnswer } | null>(null);

  useEffect(() => {
    if (!isPremium || tiles.length === 0) return;
    let isCurrent = true;
    getTileOffer(tiles).then((answer) => isCurrent && setLatest({ tiles, answer }));
    return () => {
      isCurrent = false;
    };
  }, [tiles, isPremium]);

  // An answer about other tiles would show the wrong price.
  return latest?.tiles === tiles ? latest.answer : null;
}
