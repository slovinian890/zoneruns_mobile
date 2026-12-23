import { MAX_BOUNTY_HEXES, toggleBountyHex, type HexCellId } from '../territoryService';

jest.mock('../supabase', () => ({ supabase: {} }));

const pick = (...hexes: HexCellId[]) => hexes.reduce(toggleBountyHex, [] as HexCellId[]);

describe('toggleBountyHex', () => {
  it('picks just one hex, or many', () => {
    expect(pick({ col: 1, row: 1 })).toEqual([{ col: 1, row: 1 }]);
    expect(pick({ col: 1, row: 1 }, { col: 1, row: 2 }, { col: 2, row: 1 })).toHaveLength(3);
  });

  it('takes a hex out when it is tapped again, and keeps the rest', () => {
    expect(pick({ col: 1, row: 1 }, { col: 1, row: 2 }, { col: 1, row: 1 })).toEqual([{ col: 1, row: 2 }]);
  });

  it('stops at the most the server accepts, but still lets you take one out', () => {
    const row = (count: number) => Array.from({ length: count }, (_, col) => ({ col, row: 0 }));
    const full = pick(...row(MAX_BOUNTY_HEXES + 1));

    expect(full).toEqual(row(MAX_BOUNTY_HEXES));
    expect(toggleBountyHex(full, { col: 0, row: 0 })).toHaveLength(MAX_BOUNTY_HEXES - 1);
  });
});
