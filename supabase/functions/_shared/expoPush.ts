// Handing pushes to Expo, shared by attackPush.ts and queuedPush.ts.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
/** Expo's limit per request. */
const MESSAGES_PER_REQUEST = 100;
const REQUEST_TIMEOUT_MS = 10_000;

export interface PushMessage {
  /** The phone's Expo push token. */
  to: string;
  title: string;
  body: string;
  /** Read by the app when the push is tapped (services/pushRoutes.ts). */
  data: { type: string } & Record<string, string>;
  /** Android's notification category, created by the app. */
  channelId: string;
  /** iOS: a sound file bundled with the app, otherwise the phone's normal sound. Android takes it from the channel. */
  sound?: string;
  /** iOS: a newer push with the same id takes the place of the older one. At most 64 bytes. */
  collapseId?: string;
  /** iOS: pushes with the same id are stacked together. */
  threadId?: string;
  /** iOS: the number on the app icon. */
  badge?: number;
}

/**
 * Expo answers 200 even when it can't deliver; the real outcome is one ticket
 * per message, in order. Returns null for an accepted message, else the reason.
 */
export function ticketErrors(response: unknown, messageCount: number): (string | null)[] {
  const tickets = (response as { data?: unknown } | null)?.data;
  return Array.from({ length: messageCount }, (_, i) => {
    const ticket = Array.isArray(tickets) ? tickets[i] : undefined;
    if (ticket?.status === "ok") return null;
    return ticket?.details?.error ?? ticket?.message ?? "no_ticket";
  });
}

async function postToExpo(messages: PushMessage[]): Promise<(string | null)[]> {
  const accessToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  try {
    const response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(messages.map((message) => ({ sound: "default", priority: "high", ...message }))),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      console.warn("Expo push request failed:", response.status, await response.text().catch(() => ""));
      return messages.map(() => `http_${response.status}`);
    }
    return ticketErrors(await response.json(), messages.length);
  } catch (e) {
    console.warn("Expo push request failed:", e);
    return messages.map(() => "request_failed");
  }
}

/**
 * Sends every message and forgets phones that can't be reached any more. One
 * outcome per message, in order: null when Expo accepted it, else the reason.
 * `admin` must be a service-role client: nobody else may touch push_tokens.
 */
export async function deliverPushes(admin: SupabaseClient, messages: PushMessage[]): Promise<(string | null)[]> {
  const outcomes: (string | null)[] = [];
  for (let i = 0; i < messages.length; i += MESSAGES_PER_REQUEST) {
    outcomes.push(...await postToExpo(messages.slice(i, i + MESSAGES_PER_REQUEST)));
  }

  // The app was deleted from that phone, or it stopped allowing notifications.
  const deadTokens = messages.filter((_, i) => outcomes[i] === "DeviceNotRegistered").map(({ to }) => to);
  if (deadTokens.length > 0) {
    const { error } = await admin.from("push_tokens").delete().in("token", deadTokens);
    if (error) console.warn("Could not remove dead push tokens:", error.message);
  }

  const errors = outcomes.filter((outcome) => outcome !== null);
  if (errors.length > 0) console.warn(`Push: ${errors.length} of ${messages.length} failed:`, errors.join(", "));
  return outcomes;
}
