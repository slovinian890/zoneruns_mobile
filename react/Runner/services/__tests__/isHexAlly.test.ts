import { isHexAlly } from '../territoryService';

jest.mock('../supabase', () => ({ supabase: { rpc: jest.fn(), from: jest.fn() } }));

describe('isHexAlly', () => {
  it('keeps my own hex friendly whichever clan it was captured for', () => {
    for (const capturedFor of [null, 'my-clan', 'old-clan']) {
      expect(isHexAlly('me', capturedFor, 'me', null)).toBe(true);
      expect(isHexAlly('me', capturedFor, 'me', 'my-clan')).toBe(true);
    }
  });

  it("treats my active clan's hexes as mine, and only while it is active", () => {
    expect(isHexAlly('teammate', 'my-clan', 'me', 'my-clan')).toBe(true);
    expect(isHexAlly('teammate', 'my-clan', 'me', null)).toBe(false);
  });

  it('never treats anyone else\'s hex, or an empty one, as mine', () => {
    expect(isHexAlly('rival', null, 'me', null)).toBe(false);
    expect(isHexAlly('rival', null, 'me', 'my-clan')).toBe(false);
    expect(isHexAlly('rival', 'other-clan', 'me', 'my-clan')).toBe(false);
    expect(isHexAlly(null, null, 'me', 'my-clan')).toBe(false);
  });
});
