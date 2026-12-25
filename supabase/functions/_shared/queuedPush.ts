// Pushes for messages, group chat, followers, reactions and comments. The
// events are queued by triggers in migration 052.
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { deliverPushes, type PushMessage } from "./expoPush.ts";

const EVENTS_PER_ROUND = 100;
/** Stops a flood from keeping one call running; the next call takes the rest. */
const MAX_ROUNDS = 20;

/** One row of claim_push_events. */
export interface QueuedPush {
  kind: "message" | "group_message" | "follow" | "reaction" | "comment";
  actor_id: string;
  subject_id: string;
  detail: string | null;
  actor_name: string;
  group_name: string | null;
  unread_messages: number;
  tokens: string[];
}

/** Matches the reactions under a run card (components/feed/run-post-card.tsx). */
const REACTION_EMOJI: Record<string, string> = { fire: "🔥", crown: "👑", swords: "⚔️", skull: "💀" };

/**
 * The name is the title and the text says what happened. What was written stays
 * out of it, so nothing private shows on a locked phone.
 */
export function pushContent(event: QueuedPush): Omit<PushMessage, "to"> {
  const name = event.actor_name;
  switch (event.kind) {
    case "message":
      return {
        title: name,
        body: "sent you a message",
        data: { type: "message", userId: event.actor_id },
        channelId: "messages",
        // Ten messages in a row stay one notification.
        collapseId: `message:${event.actor_id}`,
        threadId: `message:${event.actor_id}`,
        badge: event.unread_messages,
      };
    case "group_message":
      return {
        title: event.group_name ?? "Group chat",
        body: `${name} sent a message`,
        data: { type: "group_message", groupId: event.subject_id },
        channelId: "messages",
        collapseId: `group:${event.subject_id}`,
        threadId: `group:${event.subject_id}`,
      };
    case "follow":
      return {
        title: name,
        body: "started following you",
        data: { type: "follow", userId: event.actor_id },
        channelId: "social",
        threadId: "follow",
      };
    case "reaction": {
      const emoji = REACTION_EMOJI[event.detail ?? ""];
      return {
        title: name,
        body: emoji ? `reacted ${emoji} to your post` : "reacted to your post",
        data: { type: "reaction", postId: event.subject_id },
        channelId: "social",
        threadId: `post:${event.subject_id}`,
      };
    }
    case "comment":
      return {
        title: name,
        body: "commented on your post",
        data: { type: "comment", postId: event.subject_id },
        channelId: "social",
        threadId: `post:${event.subject_id}`,
      };
  }
}

/** Sends everything that is waiting. Safe to call at any time, by anyone. */
export async function sendQueuedPushes(admin: SupabaseClient): Promise<{ sent: number; failed: number }> {
  const total = { sent: 0, failed: 0 };
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const { data, error } = await admin.rpc("claim_push_events", { p_limit: EVENTS_PER_ROUND });
    if (error) throw error;

    const events = (data ?? []) as QueuedPush[];
    const outcomes = await deliverPushes(
      admin,
      events.flatMap((event) => event.tokens.map((to) => ({ to, ...pushContent(event) }))),
    );
    total.sent += outcomes.filter((outcome) => outcome === null).length;
    total.failed += outcomes.filter((outcome) => outcome !== null).length;
    if (events.length < EVENTS_PER_ROUND) break;
  }
  return total;
}
