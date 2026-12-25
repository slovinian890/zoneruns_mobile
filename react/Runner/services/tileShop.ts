/**
 * Buying free tiles with coins, for Premium. The server sets every price and
 * knows every rule (supabase/migrations/056_buy_tiles.sql).
 */
import { supabase } from '@/services/supabase';
import type { HexCellId } from '@/services/territoryService';

/** What a tile costs at the least. Mirrors tile_offer(), for runners without Premium. */
export const TILE_PRICE_FROM = 20;

export type TileShopProblem =
  | 'needs_premium'
  | 'daily_limit'
  | 'invalid_tiles'
  | 'taken'
  | 'just_fought'
  | 'too_far'
  | 'price_changed'
  | 'insufficient_coins'
  /** No answer from the server. */
  | 'no_answer';

export interface TileOffer {
  success: true;
  tiles: { col: number; row: number; price: number; /** On and around it, this week. */ fights: number }[];
  /** The total is these three together. */
  start: number;
  heat: number;
  extra: number;
  total: number;
  /** How many the runner can still buy today, these included. */
  left_today: number;
}

interface Refusal {
  success: false;
  reason: TileShopProblem;
  left_today?: number;
}

export type TileOfferAnswer = TileOffer | Refusal;

const NO_ANSWER: Refusal = { success: false, reason: 'no_answer' };

async function ask<Answer>(name: string, args: object): Promise<Answer | Refusal> {
  try {
    const { data, error } = await supabase.rpc(name, args);
    if (!error && data) return data as Answer;
    console.warn(`${name} error:`, error?.message);
  } catch (e) {
    console.warn(`${name} exception:`, e);
  }
  return NO_ANSWER;
}

const toHexes = (tiles: HexCellId[]) => tiles.map(({ col, row }) => ({ col, row }));

export const getTileOffer = (tiles: HexCellId[]): Promise<TileOfferAnswer> =>
  ask<TileOfferAnswer>('get_tile_offer', { p_hexes: toHexes(tiles) });

/** Buys all of them or none, and never for more than `total`. */
export const buyTiles = (tiles: HexCellId[], total: number) =>
  ask<{ success: true; bought: number; total: number; left_today: number } | Refusal>('buy_tiles', {
    p_hexes: toHexes(tiles),
    p_total: total,
  });

/** Why these tiles can't be bought, and what to do about it. */
export function describeProblem({ reason, left_today = 0 }: Refusal, count: number): string {
  const isOne = count === 1;
  switch (reason) {
    case 'too_far':
      return isOne
        ? 'You can only buy tiles next to your land. Run through this one to take it.'
        : 'One of these isn’t next to your land. Tap it again to take it out.';
    case 'just_fought':
      return `${isOne ? 'This tile' : 'One of these'} was fought over today. For 24 hours only a run can take it.`;
    case 'taken':
      return `${isOne ? 'This tile' : 'One of these'} belongs to someone now.`;
    case 'daily_limit':
      return left_today > 0
        ? `You can buy ${left_today} more today. Tap a tile again to take it out.`
        : 'You bought 10 tiles today, and that’s the most. You can buy more tomorrow.';
    case 'insufficient_coins':
      return 'You don’t have enough coins.';
    case 'price_changed':
      return 'The price just went up. Have a look at the new one.';
    case 'needs_premium':
      return 'Buying tiles comes with Premium.';
    default:
      return 'Check your internet and try again.';
  }
}
