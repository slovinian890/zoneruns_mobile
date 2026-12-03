// App Store Server Notifications (version 2).
//
// Apple calls this URL whenever something happens to a purchase after the
// fact: a subscription renews, expires or fails to bill, or a purchase is
// refunded. Set it in App Store Connect -> your app -> App Information ->
// App Store Server Notifications (both the Production and Sandbox URL):
//   https://<project-ref>.supabase.co/functions/v1/app-store-notifications
//
// Deploy it WITHOUT JWT checks, because Apple doesn't send a Supabase login:
//   supabase functions deploy app-store-notifications --no-verify-jwt
//
// Anyone could POST here, so the notification itself is only used to learn
// which transaction changed. The real state is then fetched from Apple's
// own server (see _shared/appStore.ts) before anything is updated.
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

interface NotificationPayload {
  notificationType?: string;
  subtype?: string;
  data?: {
    bundleId?: string;
    environment?: string;
    signedTransactionInfo?: string;
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  let signedPayload: string | undefined;
  try {
    ({ signedPayload } = await req.json());
  } catch {
    return new Response("bad request", { status: 400 });
  }
  if (!signedPayload) return new Response("bad request", { status: 400 });

  const notification = decodeJwsPayload<NotificationPayload>(signedPayload);
  const signedTx = notification?.data?.signedTransactionInfo;
  if (!notification || !signedTx) {
    // e.g. a TEST notification, or a type that carries no transaction.
    return new Response("ok");
  }

  const claimed = decodeJwsPayload<AppleTransaction>(signedTx);
  if (!claimed?.transactionId || claimed.environment === "Xcode") return new Response("ok");

  let tx: AppleTransaction | null;
  try {
    tx = await fetchTransaction(claimed.transactionId);
  } catch (e) {
    console.error("app-store-notifications: lookup failed:", e);
    // A non-2xx answer makes Apple retry the notification later.
    if (e instanceof AppStoreUnavailableError) return new Response("retry", { status: 503 });
    throw e;
  }
  if (!tx || tx.bundleId !== BUNDLE_ID) return new Response("ok");

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data, error } = await admin.rpc("apply_iap_notification", {
    p_transaction_id: tx.transactionId,
    p_original_transaction_id: tx.originalTransactionId ?? tx.transactionId,
    p_product_id: tx.productId,
    p_environment: tx.environment,
    p_purchased_at: toIso(tx.purchaseDate),
    p_expires_at: toIso(tx.expiresDate),
    p_revoked_at: toIso(tx.revocationDate),
  });

  if (error) {
    console.error("app-store-notifications: apply failed:", error.message);
    return new Response("retry", { status: 500 });
  }

  console.log(
    `app-store-notifications: ${notification.notificationType}/${notification.subtype ?? "-"} ` +
      `${tx.productId} -> ${JSON.stringify(data)}`,
  );
  return new Response("ok");
});
