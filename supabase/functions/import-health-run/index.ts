// Garmin sync plan, Phase 2 — upload endpoint for one Apple Health (or
// future Garmin) workout. Called only when the user presses Post on the
// review popup (Phase 3) — never automatically, and never for a run the
// user chose to Discard.
//
// JWT required (the platform default — see revenuecat-webhook's comment
// on how a function opts OUT of that; this one doesn't). The user id comes
// from the validated JWT alone, never from the request body.
//
// Deploy: supabase functions deploy import-health-run
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { parseHealthRunUpload } from "../_shared/validateHealthRunUpload.ts";
import { sendAttackPushes } from "../_shared/attackPush.ts";
import { importExternalRun, type ImportExternalRunInput } from "../_shared/importRun.ts";

/** Supabase's own global: keeps the function alive for work after the response. */
declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return json({ error: "missing_authorization" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Scoped to the caller's own JWT -- only ever used to find out who's
    // calling, exactly like send-attack-push's callerClient.
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
      error: userError,
    } = await callerClient.auth.getUser();
    if (userError || !user) {
      return json({ error: "invalid_user" }, 401);
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return json({ error: "invalid_json" }, 400);
    }

    const parsed = parseHealthRunUpload(rawBody);
    if (!parsed.ok) {
      return json({ error: parsed.error }, 400);
    }
    const upload = parsed.value;

    // Elevated client for the actual writes (inserting the run, and -- if
    // claimTerritory is true -- calling the service_role-only
    // claim_territory_for_user). user.id above is what makes this safe:
    // it's already been validated against the caller's own JWT, never
    // taken from the body.
    const serviceClient = createClient(supabaseUrl, serviceRoleKey);

    const input: ImportExternalRunInput = {
      userId: user.id,
      source: "apple_health",
      externalId: upload.workoutUuid,
      startedAtUtc: upload.startedAtUtc,
      utcOffsetSeconds: upload.utcOffsetSeconds,
      durationSec: upload.durationSec,
      distanceM: upload.distanceM,
      points: upload.points.map((p) => ({ lat: p.lat, lon: p.lon, t: p.t, alt: p.alt, acc: p.acc })),
      avgHr: upload.avgHr,
      maxHr: upload.maxHr,
      elevationGainM: upload.elevationGainM,
      deviceName: upload.deviceName ?? upload.sourceName ?? null,
      description: upload.description,
      placeLabel: upload.placeLabel,
      claimTerritory: upload.claimTerritory,
    };

    const result = await importExternalRun(serviceClient, input);
    if (result.stolen?.length) {
      // After the response: the runner shouldn't wait for other people's phones.
      EdgeRuntime.waitUntil(
        sendAttackPushes(serviceClient, result.runId, user.id).catch((e) => console.error("attack push failed:", e)),
      );
    }
    return json(result, 200);
  } catch (e) {
    console.error("import-health-run error:", e);
    return json({ error: "internal_error" }, 500);
  }
});
