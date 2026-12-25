// "Under attack" pushes: one for every runner whose tiles a competitive run took
// or weakened. The alerts are written by the claim itself (migration 054), so a
// failure here never loses one: the app shows unread alerts when it is opened.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { deliverPushes, type PushMessage } from "./expoPush.ts";

const ALERTS_PER_ROUND = 100;
/** Stops a flood from keeping one call running; the next call takes the rest. */
const MAX_ROUNDS = 20;
/** Bundled with the app (app.json). App versions without it play the phone's normal sound. */
const ATTACK_SOUND = "tiles_attacked.wav";

/** One row of claim_attack_pushes. */
export interface AttackPush {
  run_id: string;
  attacker_id: string;
  attacker_name: string;
  tiles_taken: number;
  tiles_weakened: number;
  tokens: string[];
}

// Matches formatAttackMessage in the app's services/notificationsService.ts, so
// the push and the banner inside the app read the same.
export function attackMessage(attack: AttackPush): string {
  const { attacker_name: name, tiles_taken: taken, tiles_weakened: weakened } = attack;
  if (taken === 0) return `${name} weakened ${weakened} of your tiles`;
  return `${name} took ${taken} of your tiles${weakened > 0 ? ` and weakened ${weakened}` : ""}`;
}

export function attackPushContent(attack: AttackPush): Omit<PushMessage, "to"> {
  return {
    title: "⚔️ Under attack!",
    body: attackMessage(attack),
    data: { type: "attack", attackerId: attack.attacker_id },
    channelId: "attacks",
    sound: ATTACK_SOUND,
    // Switching the same run off and on again stays one notification.
    collapseId: `attack:${attack.run_id}`,
    threadId: "attack",
  };
}

/**
 * Sends every alert that is waiting. Safe to call at any time, by anyone.
 * `admin` must be a service-role client: nobody else may read push_tokens.
 */
export async function sendAttackPushes(admin: SupabaseClient): Promise<{ sent: number; failed: number }> {
  const total = { sent: 0, failed: 0 };
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { data, error } = await admin.rpc("claim_attack_pushes", { p_limit: ALERTS_PER_ROUND });
    if (error) throw error;

    const attacks = (data ?? []) as AttackPush[];
    const outcomes = await deliverPushes(
      admin,
      attacks.flatMap((attack) => attack.tokens.map((to) => ({ to, ...attackPushContent(attack) }))),
    );
    total.sent += outcomes.filter((outcome) => outcome === null).length;
    total.failed += outcomes.filter((outcome) => outcome !== null).length;
    if (attacks.length < ALERTS_PER_ROUND) break;
  }
  return total;
}
