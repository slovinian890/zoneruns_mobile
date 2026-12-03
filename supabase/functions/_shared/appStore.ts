// Talks to Apple's App Store Server API.
//
// Why ask Apple instead of trusting what the phone sends: a jailbroken
// phone or a script can send any "receipt" it likes. Looking the transaction
// up on Apple's server (over HTTPS, signed in with our own API key) is the
// simplest way to know it's a real, paid purchase for this app.
//
// Secrets this needs (Supabase dashboard -> Edge Functions -> Secrets):
//   APPLE_IAP_ISSUER_ID    App Store Connect -> Users and Access ->
//                          Integrations -> In-App Purchase -> Issuer ID
//   APPLE_IAP_KEY_ID       the Key ID of the key you generate there
//   APPLE_IAP_PRIVATE_KEY  the whole contents of the downloaded .p8 file
//   APPLE_BUNDLE_ID        com.filip90.runner (optional, that's the default)
//   ALLOW_XCODE_PURCHASES  "true" only while testing with Xcode's local
//                          StoreKit file. Leave it unset in production.
import { importPKCS8, SignJWT } from "npm:jose@5.9.6";

export const BUNDLE_ID = Deno.env.get("APPLE_BUNDLE_ID") ?? "com.filip90.runner";

/** The decoded payload of a JWSTransaction (fields we use). */
export interface AppleTransaction {
  transactionId: string;
  originalTransactionId: string;
  bundleId: string;
  productId: string;
  purchaseDate?: number;
  originalPurchaseDate?: number;
  expiresDate?: number;
  revocationDate?: number;
  environment: "Production" | "Sandbox" | "Xcode" | string;
  type?: string;
}

export class AppStoreUnavailableError extends Error {}

/**
 * Reads the middle part of a JWS without checking its signature. Only used
 * to find the transaction ID to look up, or on data that came straight from
 * Apple's server over HTTPS.
 */
export function decodeJwsPayload<T>(jws: string): T | null {
  const parts = jws.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json = new TextDecoder().decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)));
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

async function apiToken(): Promise<string> {
  const issuerId = Deno.env.get("APPLE_IAP_ISSUER_ID");
  const keyId = Deno.env.get("APPLE_IAP_KEY_ID");
  const rawKey = Deno.env.get("APPLE_IAP_PRIVATE_KEY");
  if (!issuerId || !keyId || !rawKey) {
    throw new AppStoreUnavailableError("App Store Server API secrets are not set");
  }
  // Pasting a .p8 into a secret sometimes turns its line breaks into "\n".
  const pem = rawKey.includes("\\n") ? rawKey.replace(/\\n/g, "\n") : rawKey;
  const key = await importPKCS8(pem.trim(), "ES256");
  const now = Math.floor(Date.now() / 1000);
  return await new SignJWT({ bid: BUNDLE_ID })
    .setProtectedHeader({ alg: "ES256", kid: keyId, typ: "JWT" })
    .setIssuer(issuerId)
    .setIssuedAt(now)
    .setExpirationTime(now + 15 * 60)
    .setAudience("appstoreconnect-v1")
    .sign(key);
}

const HOSTS = {
  Production: "https://api.storekit.itunes.apple.com",
  Sandbox: "https://api.storekit-sandbox.itunes.apple.com",
} as const;

/**
 * Looks a transaction up on Apple's server. Tries Production first and then
 * Sandbox, as Apple recommends (TestFlight and sandbox testers buy in
 * Sandbox). Returns null if Apple has never heard of it.
 */
export async function fetchTransaction(transactionId: string): Promise<AppleTransaction | null> {
  const token = await apiToken();
  for (const env of ["Production", "Sandbox"] as const) {
    let res: Response;
    try {
      res = await fetch(`${HOSTS[env]}/inApps/v1/transactions/${encodeURIComponent(transactionId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch (e) {
      throw new AppStoreUnavailableError(`App Store unreachable: ${e}`);
    }
    if (res.status === 404) continue;
    if (!res.ok) {
      throw new AppStoreUnavailableError(`App Store answered ${res.status}: ${await res.text()}`);
    }
    const body = (await res.json()) as { signedTransactionInfo?: string };
    if (!body.signedTransactionInfo) return null;
    return decodeJwsPayload<AppleTransaction>(body.signedTransactionInfo);
  }
  return null;
}

export const toIso = (ms?: number) => (ms ? new Date(ms).toISOString() : null);
