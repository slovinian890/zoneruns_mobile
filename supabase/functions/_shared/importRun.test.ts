// Deno tests for importRun.ts's pure helpers — the converter, downsampling,
// and the speed/accuracy sanity checks. No database involved, so these run
// with nothing but `deno test`.
//
// importExternalRun() itself (the DB-touching orchestration) is covered by
// Phase 2's edge-function tests instead (duplicate upload, declined claim,
// loop gap, car-speed route — see supabase/functions/import-health-run/),
// since exercising it for real means a Supabase client against a local
// stack, not a pure-function test.
//
// Run with: deno test supabase/functions/_shared/importRun.test.ts

import { assertEquals, assertAlmostEquals } from "jsr:@std/assert";
import {
  filterByAccuracy,
  hasSpeedViolation,
  downsamplePoints,
  sumDistanceM,
  haversineMeters,
  secondsToInterval,
  calculatePace,
  pointsToCoordinates,
  localDateAndTime,
  MAX_HORIZONTAL_ACCURACY_M,
  type ImportPoint,
} from "./importRun.ts";

// A straight line heading north, ~11.1m per 0.0001° of latitude, spaced
// 1 second apart — a plausible easy-jog GPS trace (~11 m/s would actually
// be sprinting; these are just convenient round numbers for the math).
function straightLine(n: number, stepLat = 0.0001, stepMs = 1000, startT = 1_700_000_000_000): ImportPoint[] {
  return Array.from({ length: n }, (_, i) => ({
    lat: 46.05 + stepLat * i,
    lon: 14.5,
    t: startT + i * stepMs,
  }));
}

// ── filterByAccuracy ──

Deno.test("filterByAccuracy drops points worse than the threshold", () => {
  const points: ImportPoint[] = [
    { lat: 46.05, lon: 14.5, t: 0, acc: 5 },
    { lat: 46.06, lon: 14.5, t: 1000, acc: 51 },
    { lat: 46.07, lon: 14.5, t: 2000, acc: MAX_HORIZONTAL_ACCURACY_M },
  ];
  const filtered = filterByAccuracy(points);
  assertEquals(filtered.length, 2);
  assertEquals(filtered.map((p) => p.acc), [5, MAX_HORIZONTAL_ACCURACY_M]);
});

Deno.test("filterByAccuracy keeps points that report no accuracy at all", () => {
  const points: ImportPoint[] = [{ lat: 46.05, lon: 14.5, t: 0 }];
  assertEquals(filterByAccuracy(points).length, 1);
});

// ── hasSpeedViolation ──

Deno.test("hasSpeedViolation is false for an easy-jog pace", () => {
  // ~11.1 m/s would be sprinting, so use a slower step to stay under 30 km/h (~8.33 m/s)
  const points = straightLine(10, 0.00005, 1000); // ~5.5 m/s ≈ 20 km/h
  assertEquals(hasSpeedViolation(points), false);
});

Deno.test("hasSpeedViolation catches a car-speed segment", () => {
  const points: ImportPoint[] = [
    { lat: 46.0, lon: 14.5, t: 0 },
    // ~1km covered in 60s == 60 km/h
    { lat: 46.009, lon: 14.5, t: 60_000 },
  ];
  assertEquals(hasSpeedViolation(points), true);
});

Deno.test("hasSpeedViolation ignores non-positive elapsed time instead of treating it as infinite speed", () => {
  const points: ImportPoint[] = [
    { lat: 46.0, lon: 14.5, t: 1000 },
    { lat: 46.01, lon: 14.5, t: 1000 }, // same/duplicate timestamp
    { lat: 46.0, lon: 14.5, t: 500 }, // out of order
  ];
  assertEquals(hasSpeedViolation(points), false);
});

Deno.test("hasSpeedViolation respects a custom threshold", () => {
  const points = straightLine(2, 0.00005, 1000); // ~5.5 m/s ≈ 20 km/h
  assertEquals(hasSpeedViolation(points, 15), true);
  assertEquals(hasSpeedViolation(points, 25), false);
});

// ── downsamplePoints ──

Deno.test("downsamplePoints thins a dense track but always keeps the first and last point", () => {
  const points = straightLine(100, 0.00003, 1000); // one point per second, ~3.3 m apart (~12 km/h jog) -- under both thresholds most steps, so it should visibly shrink
  const result = downsamplePoints(points);
  assertEquals(result[0], points[0]);
  assertEquals(result[result.length - 1], points[points.length - 1]);
  // Dense input (1s / ~11.1m apart) should shrink noticeably under 4s/5m thresholds
  if (result.length >= points.length) {
    throw new Error(`expected downsampling to reduce ${points.length} points, got ${result.length}`);
  }
});

Deno.test("downsamplePoints keeps an interior point once the TIME threshold is crossed, even with zero movement", () => {
  const points: ImportPoint[] = [
    { lat: 46.0, lon: 14.5, t: 0 }, // first -- always kept
    { lat: 46.0, lon: 14.5, t: 2000 }, // 2s, 0m since last kept -- under both thresholds, dropped
    { lat: 46.0, lon: 14.5, t: 5000 }, // 5s since last kept (still the 0s point, since t=2000 was dropped) -- time threshold crossed, kept
    { lat: 46.0001, lon: 14.5, t: 5500 }, // last -- always kept
  ];
  const result = downsamplePoints(points, { minIntervalSec: 4, minDistanceM: 5 });
  assertEquals(result.map((p) => p.t), [0, 5000, 5500]);
});

Deno.test("downsamplePoints keeps an interior point once the DISTANCE threshold is crossed, even with little elapsed time", () => {
  const points: ImportPoint[] = [
    { lat: 46.0, lon: 14.5, t: 0 }, // first -- always kept
    { lat: 46.0, lon: 14.5, t: 1000 }, // 1s, 0m -- under both thresholds, dropped
    { lat: 46.0, lon: 14.5, t: 2000 }, // 2s, 0m since last kept (still t=0) -- under both thresholds, dropped
    { lat: 46.0001, lon: 14.5, t: 2500 }, // 2.5s since last kept (< 4s) but ~11.1m moved (>= 5m) -- distance threshold crossed, kept
    { lat: 46.0001, lon: 14.5, t: 3000 }, // last -- always kept
  ];
  const result = downsamplePoints(points, { minIntervalSec: 4, minDistanceM: 5 });
  assertEquals(result.map((p) => p.t), [0, 2500, 3000]);
});

Deno.test("downsamplePoints drops an interior point that crosses neither threshold", () => {
  const points: ImportPoint[] = [
    { lat: 46.0, lon: 14.5, t: 0 }, // first -- always kept
    { lat: 46.0, lon: 14.5, t: 2000 }, // 2s, 0m since last kept -- below both thresholds
    { lat: 46.0, lon: 14.5, t: 3000 }, // last -- always kept
  ];
  const result = downsamplePoints(points, { minIntervalSec: 4, minDistanceM: 5 });
  assertEquals(result.length, 2);
  assertEquals(result[0].t, 0);
  assertEquals(result[1].t, 3000);
});

Deno.test("downsamplePoints passes through runs with 2 or fewer points untouched", () => {
  const points = straightLine(2);
  assertEquals(downsamplePoints(points), points);
  assertEquals(downsamplePoints([points[0]]), [points[0]]);
  assertEquals(downsamplePoints([]), []);
});

// ── sumDistanceM / haversineMeters (the converter's distance fallback) ──

Deno.test("haversineMeters of a point to itself is zero", () => {
  assertEquals(haversineMeters({ lat: 46.05, lon: 14.5 }, { lat: 46.05, lon: 14.5 }), 0);
});

Deno.test("haversineMeters matches the exact formula for a pure 1° latitude change at the equator", () => {
  // With no longitude delta, haversine reduces exactly to R * dLat(radians) --
  // a derivable fact, not a guessed real-world distance.
  const d = haversineMeters({ lat: 0, lon: 0 }, { lat: 1, lon: 0 });
  const expected = 6371000 * (Math.PI / 180);
  assertAlmostEquals(d, expected, 1);
});

Deno.test("sumDistanceM sums consecutive segments, not endpoint-to-endpoint", () => {
  const points: ImportPoint[] = [
    { lat: 46.0, lon: 14.5, t: 0 },
    { lat: 46.001, lon: 14.5, t: 1000 }, // ~111m
    { lat: 46.0, lon: 14.5, t: 2000 }, // back ~111m -- an out-and-back, not a shortcut
  ];
  const total = sumDistanceM(points);
  assertAlmostEquals(total, 222, 5);
});

Deno.test("sumDistanceM of a single point is zero", () => {
  assertEquals(sumDistanceM([{ lat: 46.0, lon: 14.5, t: 0 }]), 0);
});

// ── secondsToInterval / calculatePace (must match services/runsService.ts) ──

Deno.test("secondsToInterval matches runsService.ts's format", () => {
  assertEquals(secondsToInterval(0), "0:00:00");
  assertEquals(secondsToInterval(59), "0:00:59");
  assertEquals(secondsToInterval(60), "0:01:00");
  assertEquals(secondsToInterval(3661), "1:01:01");
  assertEquals(secondsToInterval(7325), "2:02:05");
});

Deno.test("calculatePace matches runsService.ts's format", () => {
  assertEquals(calculatePace(5, 1500), "5:00"); // 5km in 25:00 -> 5:00/km
  assertEquals(calculatePace(10, 3000), "5:00"); // 10km in 50:00 -> 5:00/km
  assertEquals(calculatePace(0, 1000), "0:00");
  assertEquals(calculatePace(5, 0), "0:00");
});

// ── pointsToCoordinates (the converter: matches exactly what ustaviTek persists) ──

Deno.test("pointsToCoordinates strips everything but latitude/longitude", () => {
  const points: ImportPoint[] = [{ lat: 46.05, lon: 14.5, t: 123, alt: 300, acc: 5 }];
  const coords = pointsToCoordinates(points);
  assertEquals(coords, [{ latitude: 46.05, longitude: 14.5 }]);
  assertEquals(Object.keys(coords[0]).sort(), ["latitude", "longitude"]);
});

// ── localDateAndTime ──

Deno.test("localDateAndTime applies a positive offset (CET, UTC+1) without crossing midnight", () => {
  const { runDate, runTime } = localDateAndTime("2026-06-01T10:00:00.000Z", 3600);
  assertEquals(runDate, "2026-06-01");
  assertEquals(runTime, "11:00:00");
});

Deno.test("localDateAndTime crosses a day boundary backward for a negative offset", () => {
  // 00:30 UTC with a -2h offset is still 22:30 the previous day locally.
  const { runDate, runTime } = localDateAndTime("2026-06-01T00:30:00.000Z", -2 * 3600);
  assertEquals(runDate, "2026-05-31");
  assertEquals(runTime, "22:30:00");
});

Deno.test("localDateAndTime crosses a day boundary forward for a positive offset", () => {
  // 23:15 UTC with a +2h offset is 01:15 the next day locally.
  const { runDate, runTime } = localDateAndTime("2026-06-01T23:15:00.000Z", 2 * 3600);
  assertEquals(runDate, "2026-06-02");
  assertEquals(runTime, "01:15:00");
});
