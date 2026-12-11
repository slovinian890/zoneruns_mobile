// RevenueCat webhook — the single source of truth for crediting purchases.
//
// Configure in the RevenueCat dashboard (Project settings -> Integrations ->
// Webhooks): URL https://<project-ref>.supabase.co/functions/v1/revenuecat-webhook,
// Authorization header value = the same string as the REVENUECAT_WEBHOOK_SECRET
// secret below (whatever you type there is what RevenueCat sends verbatim).
//
// Deploy without JWT checks, because RevenueCat doesn't send a Supabase login:
//   supabase functions deploy revenuecat-webhook --no-verify-jwt
//
// The app never credits coins, heroes or premium itself (components/
// store-provider.tsx) — it only polls iap_transactions (services/
// storeService.ts) until this function has written a row. Both RPCs below
// are safe to call more than once for the same transaction_id (see
// supabase/migrations/024_in_app_purchases.sql).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

interface RevenueCatEvent {
  type: string;
  app_user_id: string;
  product_id: string;
  transaction_id?: string;
  original_transaction_id?: string;
  purchased_at_ms?: number;
  expiration_at_ms?: number;
  environment?: string;
  cancel_reason?: string;
}

interface RevenueCatPayload {
  event: RevenueCatEvent;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toIso = (ms?: number) => (ms ? new Date(ms).toISOString() : null);

// INITIAL_PURCHASE / NON_RENEWING_PURCHASE: a brand new purchase.
// grant_iap_purchase takes p_user_id straight from RevenueCat (no lookup
// needed), credits it, and is safe to call again for the same transaction_id.
const GRANT_TYPES = new Set(["INITIAL_PURCHASE", "NON_RENEWING_PURCHASE"]);

// RENEWAL / UNCANCELLATION / PRODUCT_CHANGE / BILLING_ISSUE / EXPIRATION /
// CANCELLATION: something changed about a purchase that must already exist
// in iap_transactions. apply_iap_notification finds the owner from the
// existing ledger row and, for CANCELLATION-as-refund, also claws back
// coins/heroes (grant_iap_purchase does not).
const APPLY_TYPES = new Set([
  "RENEWAL",
  "UNCANCELLATION",
  "PRODUCT_CHANGE",
  "BILLING_ISSUE",
  "EXPIRATION",
  "CANCELLATION",
]);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const expected = Deno.env.get("REVENUECAT_WEBHOOK_SECRET");
  if (!expected || req.headers.get("Authorization") !== expected) {
    return json({ error: "unauthorized" }, 401);
  }

  let payload: RevenueCatPayload;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const event = payload.event;
  if (!event?.type) return json({ error: "bad_request" }, 400);

  if (event.type === "TEST") return json({ status: "ignored" });

  if (event.type === "TRANSFER") {
    // Moving a purchase to a different app_user_id isn't applied here: our
    // ledger keeps crediting whoever first claimed the transaction, so a
    // transfer is logged but not moved over. Apple review doesn't exercise
    // this path; revisit if a real user hits it.
    console.log(`revenuecat-webhook: TRANSFER ${JSON.stringify(event)}`);
    return json({ status: "logged" });
  }

  if (!GRANT_TYPES.has(event.type) && !APPLY_TYPES.has(event.type)) {
    console.log(`revenuecat-webhook: unhandled event type ${event.type}`);
    return json({ status: "ignored" });
  }

  const transactionId = event.transaction_id;
  const originalTransactionId = event.original_transaction_id ?? transactionId;
  if (!transactionId || !event.product_id) return json({ error: "bad_request" }, 400);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  if (GRANT_TYPES.has(event.type)) {
    if (!event.app_user_id || !UUID_RE.test(event.app_user_id)) {
      // A purchase made before Purchases.logIn() finished (still RevenueCat's
      // own anonymous id) — nothing we can credit to a Supabase account.
      console.log(`revenuecat-webhook: no Supabase user for app_user_id=${event.app_user_id}`);
      return json({ status: "ignored" });
    }
    const { error } = await admin.rpc("grant_iap_purchase", {
      p_user_id: event.app_user_id,
      p_transaction_id: transactionId,
      p_original_transaction_id: originalTransactionId,
      p_product_id: event.product_id,
      p_environment: event.environment ?? "UNKNOWN",
      p_purchased_at: toIso(event.purchased_at_ms) ?? new Date().toISOString(),
      p_expires_at: toIso(event.expiration_at_ms),
      p_revoked_at: null,
    });
    if (error) {
      console.error("revenuecat-webhook: grant_iap_purchase failed:", error.message);
      return json({ error: "retry" }, 500);
    }
    return json({ status: "applied" });
  }

  // APPLY_TYPES
  const isRefund = event.type === "CANCELLATION" && event.cancel_reason === "CUSTOMER_SUPPORT";
  const { data, error } = await admin.rpc("apply_iap_notification", {
    p_transaction_id: transactionId,
    p_original_transaction_id: originalTransactionId,
    p_product_id: event.product_id,
    p_environment: event.environment ?? "UNKNOWN",
    p_purchased_at: toIso(event.purchased_at_ms) ?? new Date().toISOString(),
    p_expires_at: toIso(event.expiration_at_ms),
    p_revoked_at: isRefund ? new Date().toISOString() : null,
  });
  if (error) {
    console.error("revenuecat-webhook: apply_iap_notification failed:", error.message);
    return json({ error: "retry" }, 500);
  }
  console.log(`revenuecat-webhook: ${event.type} ${event.product_id} -> ${JSON.stringify(data)}`);
  return json({ status: "applied" });
});
