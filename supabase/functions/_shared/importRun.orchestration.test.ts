// Deno tests for importExternalRun()'s orchestration logic — idempotency,
// the overlap/duplicate guard, the decline path, the speed/too-few-points
// skip, and claim success/failure passthrough.
//
// These run against an in-memory fake Supabase client (FakeSupabase below)
// implementing only the exact call shapes importRun.ts actually makes, NOT
// a real database — so they verify importExternalRun's own branching for
// real, but they do NOT exercise claim_territory_for_user's actual PostGIS
// geometry (loop-gap distance, real hex counts). That needs a real
// Postgres+PostGIS instance: run `supabase start` locally (or a Supabase
// branch) and point SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY at it to get
// true end-to-end coverage of e.g. "a 100m loop gap" against migration
// 028's claim_territory_for_user.
//
// Run with: deno test supabase/functions/_shared/importRun.orchestration.test.ts

import { assertEquals, assertExists } from "jsr:@std/assert";
import { importExternalRun, type ImportExternalRunInput, type ImportPoint } from "./importRun.ts";

// ── A minimal fake of just the supabase-js call shapes importRun.ts uses ──

interface FakeRow {
  id: string;
  [key: string]: unknown;
}

class FakeSupabase {
  runs: FakeRow[] = [];
  rpcCalls: { name: string; params: unknown }[] = [];
  rpcHandlers: Record<string, (params: any) => { data: unknown; error: unknown }> = {
    find_overlapping_run: () => ({ data: null, error: null }),
    claim_territory_for_user: () => ({ data: { success: false, reason: "too_few_points" }, error: null }),
  };
  private nextId = 1;
  /** Simulates "another request already inserted the row between our pre-check and our insert" without needing real concurrency. */
  simulatePreCheckMiss = false;

  from(table: string) {
    if (table !== "runs") throw new Error(`FakeSupabase only knows the runs table, got ${table}`);
    return new FakeQueryBuilder(this);
  }

  rpc(name: string, params: unknown) {
    this.rpcCalls.push({ name, params });
    const handler = this.rpcHandlers[name];
    if (!handler) throw new Error(`no fake handler registered for rpc ${name}`);
    return Promise.resolve(handler(params));
  }

  genId(): string {
    return `fake-run-${this.nextId++}`;
  }
}

class FakeQueryBuilder {
  private filters: [string, unknown][] = [];
  private pendingInsert: Record<string, unknown> | null = null;

  constructor(private db: FakeSupabase) {}

  select(_cols?: string) {
    return this;
  }

  eq(key: string, value: unknown) {
    this.filters.push([key, value]);
    return this;
  }

  insert(row: Record<string, unknown>) {
    this.pendingInsert = row;
    return this;
  }

  update(patch: Record<string, unknown>) {
    // update(...).eq(...) — applied once .eq() (below) actually runs, since
    // that's the only await point importRun.ts uses for updates.
    this.pendingInsert = { __update__: true, ...patch };
    return this;
  }

  async maybeSingle() {
    if (this.db.simulatePreCheckMiss) return { data: null, error: null };
    const row = this.matchOne();
    return { data: row ?? null, error: null };
  }

  async single() {
    if (this.pendingInsert && !("__update__" in this.pendingInsert)) {
      return this.doInsert(this.pendingInsert);
    }
    const row = this.matchOne();
    if (!row) return { data: null, error: { message: "not found" } };
    return { data: row, error: null };
  }

  // Only ever awaited directly (no .select()/.single() after it) by
  // importRun.ts's update() call — supabase-js resolves a builder with no
  // terminal method via its own thenable, which this mimics minimally.
  then(resolve: (v: { data: null; error: unknown }) => void) {
    if (this.pendingInsert && "__update__" in this.pendingInsert) {
      const { __update__, ...patch } = this.pendingInsert;
      const row = this.matchOne();
      if (row) Object.assign(row, patch);
      resolve({ data: null, error: row ? null : { message: "not found" } });
      return;
    }
    resolve({ data: null, error: null });
  }

  private matchOne(): FakeRow | undefined {
    return this.db.runs.find((r) => this.filters.every(([k, v]) => r[k] === v));
  }

  private doInsert(row: Record<string, unknown>): { data: FakeRow | null; error: unknown } {
    const conflict =
      row.external_id != null &&
      this.db.runs.some((r) => r.user_id === row.user_id && r.source === row.source && r.external_id === row.external_id);
    if (conflict) {
      return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
    }
    const newRow: FakeRow = { id: this.db.genId(), ...row };
    this.db.runs.push(newRow);
    return { data: newRow, error: null };
  }
}

// ── Fixtures ──

const START = "2026-12-01T10:00:00.000Z";
const startMs = Date.parse(START);

function easyJogPoints(n = 10): ImportPoint[] {
  // ~3 m/s, 1 point/sec -- well under the 30 km/h speed guard and the
  // 8-point minimum.
  return Array.from({ length: n }, (_, i) => ({ lat: 46.05 + 0.00003 * i, lon: 14.5, t: startMs + i * 1000 }));
}

function carSpeedPoints(): ImportPoint[] {
  return [
    { lat: 46.0, lon: 14.5, t: startMs },
    { lat: 46.009, lon: 14.5, t: startMs + 60_000 }, // ~1km in 60s == 60 km/h
    ...easyJogPoints(8).map((p) => ({ ...p, t: p.t + 70_000 })),
  ];
}

function baseInput(overrides: Partial<ImportExternalRunInput> = {}): ImportExternalRunInput {
  return {
    userId: "user-1",
    source: "apple_health",
    externalId: "workout-abc",
    startedAtUtc: START,
    utcOffsetSeconds: 3600,
    durationSec: 1800,
    distanceM: 500,
    points: easyJogPoints(),
    avgHr: 140,
    maxHr: 160,
    elevationGainM: 10,
    deviceName: "Apple Watch Series 9",
    claimTerritory: true,
    ...overrides,
  };
}

// ── Tests ──

Deno.test("importExternalRun: already imported returns early and touches nothing else", async () => {
  const db = new FakeSupabase();
  db.runs.push({ id: "existing-run", user_id: "user-1", source: "apple_health", external_id: "workout-abc" });

  const result = await importExternalRun(db as any, baseInput());

  assertEquals(result.status, "already_imported");
  assertEquals(result.runId, "existing-run");
  assertEquals(db.runs.length, 1); // no new row inserted
  assertEquals(db.rpcCalls.length, 0); // neither find_overlapping_run nor claim_territory_for_user was called
});

Deno.test("importExternalRun: a concurrent duplicate insert (23505) recovers as already_imported, not a second row", async () => {
  const db = new FakeSupabase();
  db.runs.push({ id: "existing-run", user_id: "user-1", source: "apple_health", external_id: "workout-abc" });
  db.simulatePreCheckMiss = true; // the pre-check races and misses the row that's already there

  const result = await importExternalRun(db as any, baseInput());

  assertEquals(result.status, "already_imported");
  assertEquals(result.runId, "existing-run");
  assertEquals(db.runs.length, 1); // still exactly one row -- the insert did not succeed in duplicating it
});

Deno.test("importExternalRun: claimTerritory false saves the run and never calls the claim RPC", async () => {
  const db = new FakeSupabase();
  const result = await importExternalRun(db as any, baseInput({ claimTerritory: false }));

  assertEquals(result.status, "declined");
  assertEquals(result.success, false);
  assertEquals(db.runs.length, 1);
  assertEquals(db.runs[0].claim_skipped_reason, "user_declined");
  assertEquals(
    db.rpcCalls.some((c) => c.name === "claim_territory_for_user"),
    false,
  );
});

Deno.test("importExternalRun: an overlapping run is saved with duplicate_of set and never claims", async () => {
  const db = new FakeSupabase();
  db.rpcHandlers.find_overlapping_run = () => ({ data: "phone-run-id", error: null });

  const result = await importExternalRun(db as any, baseInput());

  assertEquals(result.status, "duplicate");
  assertEquals(db.runs[0].duplicate_of, "phone-run-id");
  assertEquals(db.runs[0].claim_skipped_reason, "duplicate");
  assertEquals(
    db.rpcCalls.some((c) => c.name === "claim_territory_for_user"),
    false,
  );
});

Deno.test("importExternalRun: a car-speed route saves but doesn't claim, reason 'speed'", async () => {
  const db = new FakeSupabase();
  const result = await importExternalRun(db as any, baseInput({ points: carSpeedPoints() }));

  assertEquals(result.status, "not_claimed");
  assertEquals(result.reason, "speed");
  assertEquals(db.runs[0].claim_skipped_reason, "speed");
  assertEquals(
    db.rpcCalls.some((c) => c.name === "claim_territory_for_user"),
    false,
  );
});

Deno.test("importExternalRun: fewer than 8 (accuracy-filtered) points saves but doesn't claim, reason 'too_few_points'", async () => {
  const db = new FakeSupabase();
  const result = await importExternalRun(db as any, baseInput({ points: easyJogPoints(5) }));

  assertEquals(result.status, "not_claimed");
  assertEquals(result.reason, "too_few_points");
  assertEquals(db.runs[0].claim_skipped_reason, "too_few_points");
});

Deno.test("importExternalRun: a successful claim passes claimed_hex_count/area through as zonesClaimed and leaves claim_skipped_reason null", async () => {
  const db = new FakeSupabase();
  db.rpcHandlers.claim_territory_for_user = () => ({
    data: { success: true, claim_mode: "path", claimed_hex_count: 3, claimed_area_m2: 450, total_area_m2: 1200 },
    error: null,
  });

  const result = await importExternalRun(db as any, baseInput());

  assertEquals(result.status, "claimed");
  assertEquals(result.zonesClaimed, 3);
  assertEquals(result.claimed_area_m2, 450);
  assertEquals(db.runs[0].claim_skipped_reason, null);
});

Deno.test("importExternalRun: a failed claim (e.g. daily_limit_reached) writes the reason back onto the saved run", async () => {
  const db = new FakeSupabase();
  db.rpcHandlers.claim_territory_for_user = () => ({ data: { success: false, reason: "daily_limit_reached" }, error: null });

  const result = await importExternalRun(db as any, baseInput());

  assertEquals(result.status, "not_claimed");
  assertEquals(result.reason, "daily_limit_reached");
  assertEquals(db.runs[0].claim_skipped_reason, "daily_limit_reached");
});

Deno.test("importExternalRun: falls back to summing GPS points when distanceM is null", async () => {
  const db = new FakeSupabase();
  const result = await importExternalRun(db as any, baseInput({ distanceM: null }));

  assertExists(result.runId);
  const stored = db.runs[0];
  // easyJogPoints(10) covers ~9 steps of ~3.336m => ~30m => ~0.03km
  assertEquals((stored.distance_km as number) > 0, true);
  assertEquals((stored.distance_km as number) < 1, true);
});

Deno.test("importExternalRun: stores only {latitude, longitude} coordinates, matching what phone runs persist", async () => {
  const db = new FakeSupabase();
  await importExternalRun(db as any, baseInput());

  const coords = (db.runs[0].route_data as any).coordinates as Record<string, unknown>[];
  assertEquals(coords.length > 0, true);
  for (const c of coords) {
    assertEquals(Object.keys(c).sort(), ["latitude", "longitude"]);
  }
});
