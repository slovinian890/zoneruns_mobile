// Confirms an App Store purchase and credits it to the signed-in user.
//
// The app calls this right after StoreKit reports a purchase (and again for
// any purchase that was never finished, e.g. the app was killed mid-way).
// Body: { store: "apple", purchaseToken: <StoreKit 2 JWS>, productId }
//
// The answer is the PurchaseConfirmation shape expo-iap's purchase flow
// expects ({ status: "entitled", alreadyGranted } etc.). The app only
// finishes the StoreKit transaction once this says "entitled", so if
// anything here fails the purchase is retried later instead of being lost.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  AppleTransaction,
  AppStoreUnavailableError,
  BUNDLE_ID,
  decodeJwsPayload,
  fetchTransaction,
  toIso,
} from "../_shared/appStore.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const RETRY_LATER = { status: "verification_delayed", retryAfterMs: 60_000 };

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "missing_authorization" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userError } = await callerClient.auth.getUser();
  if (userError || !userData.user) return json({ error: "invalid_user" }, 401);
  const userId = userData.user.id;

  let body: { store?: string; purchaseToken?: string; productId?: string };
  try {
    body = await req.json();
  } catch {
    return json({ status: "invalid", reason: "bad_request" });
  }
  if (body.store !== "apple" || !body.purchaseToken || !body.productId) {
    return json({ status: "invalid", reason: "bad_request" });
  }

  const claimed = decodeJwsPayload<AppleTransaction>(body.purchaseToken);
  if (!claimed?.transactionId) return json({ status: "invalid", reason: "unreadable_token" });

  let tx: AppleTransaction | null;
  if (claimed.environment === "Xcode") {
    // Purchases made with Xcode's local StoreKit file never reach Apple's
    // servers, so they can't be looked up. Accept them only while testing.
    if (Deno.env.get("ALLOW_XCODE_PURCHASES") !== "true") {
      return json({ status: "test_account_restricted" });
    }
    // Xcode numbers its test transactions 0, 1, 2... and starts over when
    // you delete them in Xcode, so make the IDs unique per purchase time.
    tx = {
      ...claimed,
      transactionId: `xcode-${claimed.purchaseDate}-${claimed.transactionId}`,
      originalTransactionId: `xcode-${claimed.originalPurchaseDate}-${claimed.originalTransactionId}`,
    };
  } else {
    try {
      tx = await fetchTransaction(claimed.transactionId);
    } catch (e) {
      console.error("verify-purchase: App Store lookup failed:", e);
      if (e instanceof AppStoreUnavailableError) return json(RETRY_LATER);
      throw e;
    }
  }

  if (!tx) return json({ status: "invalid", reason: "not_found" });
  if (tx.bundleId !== BUNDLE_ID) return json({ status: "invalid", reason: "wrong_app" });
  if (tx.productId !== body.productId) return json({ status: "invalid", reason: "wrong_product" });

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const { data, error } = await admin.rpc("grant_iap_purchase", {
    p_user_id: userId,
    p_transaction_id: tx.transactionId,
    p_original_transaction_id: tx.originalTransactionId ?? tx.transactionId,
    p_product_id: tx.productId,
    p_environment: tx.environment,
    p_purchased_at: toIso(tx.purchaseDate),
    p_expires_at: toIso(tx.expiresDate),
    p_revoked_at: toIso(tx.revocationDate),
  });

  if (error) {
    console.error("verify-purchase: grant failed:", error.message);
    return json(RETRY_LATER);
  }

  const result = data as { status: string; already_granted?: boolean; reason?: string };
  switch (result.status) {
    case "entitled":
      if (tx.expiresDate && tx.expiresDate < Date.now()) {
        // An old, already-expired subscription period (e.g. found during a
        // restore). Recorded, but it doesn't grant premium.
        return json({ status: "invalid", reason: "expired" });
      }
      return json({ status: "entitled", alreadyGranted: !!result.already_granted });
    case "ownership_conflict":
      return json({ status: "ownership_conflict", alreadyGranted: true });
    default:
      return json({ status: "invalid", reason: result.reason ?? "rejected" });
  }
});
