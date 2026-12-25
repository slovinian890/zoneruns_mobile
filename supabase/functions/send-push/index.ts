// Sends the pushes waiting in push_events and attack_alerts. Called by the
// database itself (queue_push in migration 052, alert_attack_victims in 054)
// whenever something new is waiting.
//
// Deploy without JWT checks, because the database has no login to send:
//   supabase functions deploy send-push --no-verify-jwt
// It takes no input and only sends what the database queued, so a stranger
// calling it changes nothing. It also tells them nothing.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { sendAttackPushes } from "../_shared/attackPush.ts";
import { sendQueuedPushes } from "../_shared/queuedPush.ts";

Deno.serve(async () => {
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // Side by side, so trouble with one kind doesn't hold up the other.
  const results = await Promise.allSettled([sendAttackPushes(admin), sendQueuedPushes(admin)]);

  let status = 204;
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("send-push exception:", result.reason);
      status = 500;
    } else if (result.value.sent + result.value.failed > 0) {
      console.log(`Pushes: ${result.value.sent} sent, ${result.value.failed} failed`);
    }
  }
  return new Response(null, { status });
});
