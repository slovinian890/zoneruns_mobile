import { applyReaction, cardFromRoute, hideRouteEnds } from '../runCardsService';

jest.mock('../supabase', () => ({ supabase: {} }));

/** A straight run north; 0.001 degrees of latitude is about 111 m. */
const northRun = (points: number): [number, number][] =>
  Array.from({ length: points }, (_, i) => [14.5, 46 + i * 0.001]);

describe('hideRouteEnds', () => {
  it('cuts 200 m off both ends', () => {
    const shown = hideRouteEnds(northRun(11))!; // about 1112 m
    expect(shown[0][1]).toBeCloseTo(46 + 0.0018, 4);
    expect(shown[shown.length - 1][1]).toBeCloseTo(46.01 - 0.0018, 4);
  });

  it('shows no route for a run too short to hide', () => {
    expect(hideRouteEnds(northRun(4))).toBeNull();
    expect(hideRouteEnds([])).toBeNull();
  });
});

describe('cardFromRoute', () => {
  it('only gives a rough place for a short run', () => {
    const card = cardFromRoute({ coordinates: [{ latitude: 46.05678, longitude: 14.50512 }] } as any);
    expect(card.route).toBeNull();
    expect(card.center).toEqual([14.51, 46.06]);
  });
});

describe('applyReaction', () => {
  it('adds, switches and takes back a reaction', () => {
    const added = applyReaction({ counts: { fire: 2 }, mine: null, total: 2 }, 'crown');
    expect(added).toEqual({ counts: { fire: 2, crown: 1 }, mine: 'crown', total: 3 });
    const switched = applyReaction(added, 'fire');
    expect(switched).toEqual({ counts: { fire: 3, crown: 0 }, mine: 'fire', total: 3 });
    expect(applyReaction(switched, 'fire')).toEqual({ counts: { fire: 2, crown: 0 }, mine: null, total: 2 });
  });

  it('keeps a plain total when the server has no reactions yet', () => {
    expect(applyReaction({ counts: null, mine: null, total: 4 }, 'fire')).toEqual({ counts: null, mine: 'fire', total: 5 });
  });
});
