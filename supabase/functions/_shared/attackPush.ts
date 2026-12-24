// "Under attack" pushes, shared by the two places a run can take territory:
// send-attack-push (phone runs, called by the attacker's app) and
// import-health-run (Apple Watch runs, claimed on the server).
//
// The attack_notifications rows already exist by the time this runs. This only
// delivers them, so a failure here never loses an alert: the app shows unread
// rows the next time the victim opens it.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
/** Expo's limit per request. */
const MESSAGES_PER_REQUEST = 100;
const REQUEST_TIMEOUT_MS = 10_000;

export interface AttackRow {
  id: string;
  victim_id: string;
  attacker_id: string;
  attacker_username: string;
  attacker_display_name: string | null;
  area_m2: number;
  place_label: string | null;
}

export interface AttackPushResult {
  /** Phones Expo accepted a push for. */
  sent: number;
  /** Phones we tried to reach. */
  recipients: number;
  /** Why Expo turned the others down, e.g. "DeviceNotRegistered". */
  errors: string[];
}

/** Ground covered by one tile. Matches tilesFromArea and formatTiles in the app's services/tiles.ts. */
const TILE_AREA_M2 = 2340;

export function formatTiles(areaM2: number): string {
  const tiles = Math.max(1, Math.round(areaM2 / TILE_AREA_M2));
  return `${tiles.toLocaleString("en-US")} ${tiles === 1 ? "tile" : "tiles"}`;
}

// Matches formatAttackMessage in the app's services/notificationsService.ts, so
// the push and the banner inside the app read the same.
export function attackMessage(row: AttackRow): { title: string; body: string } {
  const name = row.attacker_display_name || row.attacker_username || "Someone";
  const placeClause = row.place_label ? ` near ${row.place_label}` : "";
  return {
    title: "⚔️ Under attack!",
    body: `${name} just took ${formatTiles(row.area_m2)}${placeClause} from you`,
  };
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

async function postToExpo(messages: unknown[]): Promise<(string | null)[]> {
  const accessToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  try {
    const response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(messages),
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
 * Pushes every alert from this run that hasn't gone out yet. Only rows where
 * `attackerId` is the attacker are touched, so one runner can't send another's.
 * `admin` must be a service-role client: nobody else may read push_tokens.
 */
export async function sendAttackPushes(
  admin: SupabaseClient,
  runId: string,
  attackerId: string,
): Promise<AttackPushResult> {
  const { data: rows, error: rowsError } = await admin
    .from("attack_notifications")
    .select("id, victim_id, attacker_id, attacker_username, attacker_display_name, area_m2, place_label")
    .eq("run_id", runId)
    .eq("attacker_id", attackerId)
    .is("pushed_at", null);
  if (rowsError) throw rowsError;

  const attacks = (rows ?? []) as AttackRow[];
  if (attacks.length === 0) return { sent: 0, recipients: 0, errors: [] };

  const { data: tokenRows, error: tokenError } = await admin
    .from("push_tokens")
    .select("user_id, token")
    .in("user_id", [...new Set(attacks.map((row) => row.victim_id))]);
  if (tokenError) throw tokenError;

  const phones = (tokenRows ?? []) as { user_id: string; token: string }[];
  const deliveries = attacks.flatMap((row) =>
    phones.filter((phone) => phone.user_id === row.victim_id).map((phone) => ({ row, token: phone.token }))
  );

  const outcomes: (string | null)[] = [];
  for (let i = 0; i < deliveries.length; i += MESSAGES_PER_REQUEST) {
    const batch = deliveries.slice(i, i + MESSAGES_PER_REQUEST).map(({ row, token }) => ({
      to: token,
      ...attackMessage(row),
      sound: "default",
      priority: "high",
      channelId: "attacks",
      data: { type: "attack", attackerId: row.attacker_id },
    }));
    outcomes.push(...await postToExpo(batch));
  }

  const pushedIds = new Set(deliveries.filter((_, i) => outcomes[i] === null).map(({ row }) => row.id));
  if (pushedIds.size > 0) {
    const { error } = await admin
      .from("attack_notifications")
      .update({ pushed_at: new Date().toISOString() })
      .in("id", [...pushedIds]);
    if (error) console.warn("Could not mark attack alerts as pushed:", error.message);
  }

  // The app was deleted from that phone, or it stopped allowing notifications.
  const deadTokens = deliveries.filter((_, i) => outcomes[i] === "DeviceNotRegistered").map(({ token }) => token);
  if (deadTokens.length > 0) {
    const { error } = await admin.from("push_tokens").delete().in("token", deadTokens);
    if (error) console.warn("Could not remove dead push tokens:", error.message);
  }

  const errors = outcomes.filter((outcome): outcome is string => outcome !== null);
  if (errors.length > 0) console.warn(`Attack push: ${errors.length} of ${deliveries.length} failed:`, errors.join(", "));
  return { sent: deliveries.length - errors.length, recipients: deliveries.length, errors };
}
