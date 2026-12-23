import type { LocationObject } from 'expo-location';
import { MIN_ROUTE_POINTS, resumeTrack, shouldDisplayFix, startTrack, trackFix, TrackState } from '../gpsTracking';
import { distanceMeters } from '../territoryService';

// claim_territory_from_run's min_points — a route shorter than this is the
// "Not enough GPS points" error.
const SERVER_MIN_POINTS = 8;

const START = { latitude: 46.05, longitude: 14.505 };
const T0 = 1_800_000_000_000;
const M_PER_DEG_LAT = 111_195;

type FixOptions = { northM?: number; accuracy?: number | null; speed?: number | null };

/** A fix `atS` seconds into the run, `northM` meters north of the start. */
function fix(atS: number, { northM = 0, accuracy = 5, speed = null }: FixOptions = {}): LocationObject {
  return {
    coords: {
      latitude: START.latitude + northM / M_PER_DEG_LAT,
      longitude: START.longitude,
      altitude: null,
      accuracy,
      altitudeAccuracy: null,
      heading: null,
      speed,
    },
    timestamp: T0 + atS * 1000,
  };
}

function replay(state: TrackState, fixes: LocationObject[]) {
  const points = state.anchor ? [{ latitude: state.anchor.latitude, longitude: state.anchor.longitude }] : [];
  let meters = 0;
  for (const f of fixes) {
    const step = trackFix(state, f);
    state = step.state;
    meters += step.addedMeters;
    if (step.point) points.push(step.point);
  }
  return { state, points, meters };
}

const seconds = (n: number) => Array.from({ length: n }, (_, i) => i + 1);
/** Repeatable GPS wobble within ±amplitude meters. */
const wobble = (s: number, amplitude: number) => Math.sin(s * 2.3) * amplitude;

describe('standing still', () => {
  it('records enough points to claim after 30 s, and no distance', () => {
    const run = replay(startTrack(fix(0)), seconds(30).map((s) => fix(s, { northM: wobble(s, 3), speed: 0.1 })));
    expect(run.points.length).toBeGreaterThanOrEqual(SERVER_MIN_POINTS);
    expect(run.meters).toBe(0);
  });

  it('keeps every point on the spot, so jitter cannot reach a neighbouring hex', () => {
    const run = replay(startTrack(fix(0)), seconds(30).map((s) => fix(s, { northM: wobble(s, 12), accuracy: 15 })));
    run.points.forEach((p) => expect(distanceMeters(p, START)).toBeLessThan(0.01));
  });

  it('still records enough points with a weak indoor signal', () => {
    const run = replay(
      startTrack(fix(0, { accuracy: 50 })),
      seconds(30).map((s) => fix(s, { northM: wobble(s, 20), accuracy: 50 })),
    );
    expect(run.points.length).toBeGreaterThanOrEqual(SERVER_MIN_POINTS);
    expect(run.meters).toBe(0);
  });

  it('does not grow the route forever during a long stop', () => {
    const run = replay(startTrack(fix(0)), seconds(600).map((s) => fix(s, { speed: 0 })));
    expect(run.points.length).toBe(MIN_ROUTE_POINTS);
  });
});

describe('moving', () => {
  it('measures a 300 m run closely and keeps about one point per second', () => {
    const run = replay(startTrack(fix(0)), seconds(100).map((s) => fix(s, { northM: s * 3, speed: 3 })));
    expect(run.meters).toBeGreaterThan(290);
    expect(run.meters).toBeLessThan(310);
    expect(run.points.length).toBeGreaterThan(90);
  });

  it('adds up a slow walk even when the phone reports no speed', () => {
    const run = replay(startTrack(fix(0)), seconds(100).map((s) => fix(s, { northM: s, accuracy: 10, speed: -1 })));
    expect(run.meters).toBeGreaterThan(85);
    expect(run.meters).toBeLessThan(105);
  });
});

describe('bad signal', () => {
  it('ignores a single jump', () => {
    const run = replay(startTrack(fix(0)), [fix(1, { northM: 90 }), fix(2, { northM: 1 })]);
    expect(run.meters).toBe(0);
    run.points.forEach((p) => expect(distanceMeters(p, START)).toBeLessThan(5));
  });

  it('keeps counting after a stretch without signal longer than 100 m', () => {
    const before = replay(startTrack(fix(0)), seconds(10).map((s) => fix(s, { northM: s * 3, speed: 3 })));
    const after = replay(before.state, seconds(20).map((s) => fix(60 + s, { northM: 180 + s * 3, speed: 3 })));
    expect(before.meters + after.meters).toBeGreaterThan(230);
    expect(before.meters + after.meters).toBeLessThan(245);
  });

  it('does not count correcting a rough start as distance', () => {
    const rough = replay(startTrack(null), seconds(12).map((s) => fix(s, { accuracy: 60 })));
    expect(rough.state.anchor?.accuracy).toBe(60);
    const corrected = replay(rough.state, [fix(13, { northM: 45, accuracy: 5 })]);
    expect(corrected.meters).toBe(0);
    expect(corrected.state.anchor?.accuracy).toBe(5);
  });

  it('keeps measuring a run whose signal never gets good', () => {
    const run = replay(
      startTrack(fix(0, { accuracy: 40 })),
      seconds(300).map((s) => fix(s, { northM: s * 3 + wobble(s, 10), accuracy: 40, speed: 3 })),
    );
    expect(run.meters).toBeGreaterThan(780);
    expect(run.meters).toBeLessThan(950);
    expect(run.points.length).toBeGreaterThanOrEqual(SERVER_MIN_POINTS);
  });

  it('keeps measuring when the signal turns weak halfway, and when it comes back', () => {
    const accuracyAt = (s: number) => (s > 60 && s <= 180 ? 45 : 6);
    const run = replay(
      startTrack(fix(0)),
      seconds(240).map((s) => fix(s, { northM: s * 3, accuracy: accuracyAt(s), speed: 3 })),
    );
    expect(run.meters).toBeGreaterThan(660);
    expect(run.meters).toBeLessThan(740);
  });

  it('measures weak movement without a speed reading too', () => {
    const run = replay(
      startTrack(fix(0)),
      seconds(300).map((s) => fix(s, { northM: s * 3, accuracy: 40, speed: -1 })),
    );
    expect(run.meters).toBeGreaterThan(800);
    expect(run.meters).toBeLessThan(910);
  });

  it('does not take weak wobble for movement while the phone reports no speed', () => {
    const run = replay(
      startTrack(fix(0)),
      seconds(300).map((s) => fix(s, { northM: wobble(s, 60), accuracy: 40, speed: 0 })),
    );
    expect(run.meters).toBe(0);
  });

  it('never measures from fixes too rough to place the runner', () => {
    const run = replay(
      startTrack(fix(0)),
      seconds(300).map((s) => fix(s, { northM: s * 3, accuracy: 200, speed: 3 })),
    );
    expect(run.meters).toBe(0);
  });

  it('never records coordinates iOS marks invalid', () => {
    expect(startTrack(fix(0, { accuracy: -1 })).anchor).toBeNull();
    expect(trackFix(startTrack(null), fix(1, { accuracy: -1 })).point).toBeNull();
  });
});

it('does not count ground covered while paused', () => {
  const paused = resumeTrack(startTrack(fix(0)));
  const run = replay(paused, [fix(60, { northM: 200, speed: 3 }), fix(62, { northM: 206, speed: 3 })]);
  expect(run.meters).toBeGreaterThan(5);
  expect(run.meters).toBeLessThan(7);
});

describe('shouldDisplayFix', () => {
  it('shows fixes too rough for the route, so the dot does not freeze', () => {
    expect(shouldDisplayFix(fix(1, { accuracy: 60 }), T0)).toBe(true);
  });

  it('shows a very rough fix only when nothing better came recently', () => {
    const rough = fix(5, { accuracy: 900 });
    expect(shouldDisplayFix(rough, T0)).toBe(false);
    expect(shouldDisplayFix(rough, T0 - 20_000)).toBe(true);
    expect(shouldDisplayFix(rough, null)).toBe(true);
  });
});
