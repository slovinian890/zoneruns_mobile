// Deno tests for import-health-run's request validation. Pure — no HTTP
// server, no database.
//
// Run with: deno test supabase/functions/_shared/validateHealthRunUpload.test.ts

import { assertEquals } from "jsr:@std/assert";
import {
  parseHealthRunUpload,
  MAX_UPLOAD_POINTS,
  MAX_DURATION_SEC,
  POINT_WINDOW_SLACK_SEC,
} from "./validateHealthRunUpload.ts";

function validBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    workoutUuid: "ABCD-1234",
    startedAtUtc: "2026-12-01T10:00:00.000Z",
    endedAtUtc: "2026-12-01T10:30:00.000Z",
    utcOffsetSeconds: 3600,
    durationSec: 1800,
    distanceM: 5000,
    avgHr: 145,
    maxHr: 170,
    elevationGainM: 50,
    description: "Morning run",
    claimTerritory: true,
    deviceName: "Apple Watch Series 9",
    sourceName: "Workout",
    points: [
      { lat: 46.05, lon: 14.5, t: Date.parse("2026-12-01T10:00:00.000Z") },
      { lat: 46.06, lon: 14.5, t: Date.parse("2026-12-01T10:15:00.000Z") },
    ],
    ...overrides,
  };
}

Deno.test("parseHealthRunUpload accepts a well-formed body", () => {
  const result = parseHealthRunUpload(validBody());
  assertEquals(result.ok, true);
});

Deno.test("parseHealthRunUpload accepts null for every nullable field", () => {
  const result = parseHealthRunUpload(
    validBody({ distanceM: null, avgHr: null, maxHr: null, elevationGainM: null, description: null, deviceName: null, sourceName: null }),
  );
  assertEquals(result.ok, true);
});

Deno.test("parseHealthRunUpload defaults placeLabel to null when omitted", () => {
  const result = parseHealthRunUpload(validBody());
  if (!result.ok) throw new Error("expected ok");
  assertEquals(result.value.placeLabel, null);
});

Deno.test("parseHealthRunUpload rejects a non-object body", () => {
  assertEquals(parseHealthRunUpload("not an object").ok, false);
  assertEquals(parseHealthRunUpload(null).ok, false);
  assertEquals(parseHealthRunUpload([1, 2, 3]).ok, false);
});

Deno.test("parseHealthRunUpload rejects a missing/empty workoutUuid", () => {
  assertEquals(parseHealthRunUpload(validBody({ workoutUuid: "" })).ok, false);
  assertEquals(parseHealthRunUpload(validBody({ workoutUuid: undefined })).ok, false);
  assertEquals(parseHealthRunUpload(validBody({ workoutUuid: 12345 })).ok, false);
});

Deno.test("parseHealthRunUpload rejects an unparseable date", () => {
  assertEquals(parseHealthRunUpload(validBody({ startedAtUtc: "not a date" })).ok, false);
  assertEquals(parseHealthRunUpload(validBody({ endedAtUtc: "not a date" })).ok, false);
});

Deno.test("parseHealthRunUpload rejects endedAtUtc at or before startedAtUtc", () => {
  assertEquals(parseHealthRunUpload(validBody({ endedAtUtc: "2026-12-01T10:00:00.000Z" })).ok, false); // equal
  assertEquals(parseHealthRunUpload(validBody({ endedAtUtc: "2026-12-01T09:00:00.000Z" })).ok, false); // before
});

Deno.test("parseHealthRunUpload rejects durationSec over the 4-hour limit", () => {
  assertEquals(parseHealthRunUpload(validBody({ durationSec: MAX_DURATION_SEC })).ok, true); // exactly at the limit is fine
  assertEquals(parseHealthRunUpload(validBody({ durationSec: MAX_DURATION_SEC + 1 })).ok, false);
  assertEquals(parseHealthRunUpload(validBody({ durationSec: 0 })).ok, false);
  assertEquals(parseHealthRunUpload(validBody({ durationSec: -10 })).ok, false);
});

Deno.test("parseHealthRunUpload rejects an oversize body (too many points)", () => {
  const tooMany = Array.from({ length: MAX_UPLOAD_POINTS + 1 }, (_, i) => ({ lat: 46.0, lon: 14.5, t: 1000 + i }));
  const result = parseHealthRunUpload(validBody({ points: tooMany }));
  assertEquals(result.ok, false);
});

Deno.test("parseHealthRunUpload accepts exactly MAX_UPLOAD_POINTS points", () => {
  const started = Date.parse("2026-12-01T10:00:00.000Z");
  const exactly = Array.from({ length: MAX_UPLOAD_POINTS }, (_, i) => ({ lat: 46.0, lon: 14.5, t: started + i }));
  const result = parseHealthRunUpload(validBody({ points: exactly }));
  assertEquals(result.ok, true);
});

Deno.test("parseHealthRunUpload rejects a point outside the time window", () => {
  const started = Date.parse("2026-12-01T10:00:00.000Z");
  const tooEarly = started - (POINT_WINDOW_SLACK_SEC + 1) * 1000;
  const result = parseHealthRunUpload(validBody({ points: [{ lat: 46.0, lon: 14.5, t: tooEarly }] }));
  assertEquals(result.ok, false);
});

Deno.test("parseHealthRunUpload accepts a point right at the ±60s slack boundary", () => {
  const started = Date.parse("2026-12-01T10:00:00.000Z");
  const ended = Date.parse("2026-12-01T10:30:00.000Z");
  const result = parseHealthRunUpload(
    validBody({
      points: [
        { lat: 46.0, lon: 14.5, t: started - POINT_WINDOW_SLACK_SEC * 1000 },
        { lat: 46.0, lon: 14.5, t: ended + POINT_WINDOW_SLACK_SEC * 1000 },
      ],
    }),
  );
  assertEquals(result.ok, true);
});

Deno.test("parseHealthRunUpload rejects an out-of-range lat/lon", () => {
  assertEquals(parseHealthRunUpload(validBody({ points: [{ lat: 91, lon: 14.5, t: 1000 }] })).ok, false);
  assertEquals(parseHealthRunUpload(validBody({ points: [{ lat: 46.0, lon: 181, t: 1000 }] })).ok, false);
});

Deno.test("parseHealthRunUpload rejects an implausible heart rate", () => {
  assertEquals(parseHealthRunUpload(validBody({ avgHr: 400 })).ok, false);
  assertEquals(parseHealthRunUpload(validBody({ avgHr: -5 })).ok, false);
});

Deno.test("parseHealthRunUpload rejects a non-boolean claimTerritory", () => {
  assertEquals(parseHealthRunUpload(validBody({ claimTerritory: "yes" })).ok, false);
  assertEquals(parseHealthRunUpload(validBody({ claimTerritory: undefined })).ok, false);
});

Deno.test("parseHealthRunUpload ignores unknown extra fields instead of rejecting them", () => {
  const result = parseHealthRunUpload(validBody({ somethingUnexpected: "whatever" }));
  assertEquals(result.ok, true);
});
