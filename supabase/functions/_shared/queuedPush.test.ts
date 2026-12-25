// Run with: deno test --allow-env supabase/functions/_shared/queuedPush.test.ts
// Expo is replaced by a fake, so nothing here reaches a real phone.

import { assert, assertEquals } from "jsr:@std/assert";
import { pushContent, type QueuedPush, sendQueuedPushes } from "./queuedPush.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const event = (over: Partial<QueuedPush> = {}): QueuedPush => ({
  kind: "message",
  actor_id: USER,
  subject_id: USER,
  detail: null,
  actor_name: "Marko",
  group_name: null,
  unread_messages: 3,
  tokens: ["phone-1"],
  ...over,
});

/** Hands out one batch per claim, like claim_push_events. */
function fakeAdmin(batches: QueuedPush[][]) {
  const deleted: string[] = [];
  const admin = {
    rpc: () => Promise.resolve({ data: batches.shift() ?? [], error: null }),
    from: () => ({
      delete: () => ({
        in: (_: string, tokens: string[]) => {
          deleted.push(...tokens);
          return Promise.resolve({ error: null });
        },
      }),
    }),
  };
  // deno-lint-ignore no-explicit-any
  return { admin: admin as any, deleted };
}

async function withExpo<T>(ticket: (to: string) => unknown, run: () => Promise<T>) {
  const realFetch = globalThis.fetch;
  // deno-lint-ignore no-explicit-any
  const sent: any[] = [];
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    const messages = JSON.parse(init.body as string);
    sent.push(...messages);
    return Promise.resolve(Response.json({ data: messages.map((m: { to: string }) => ticket(m.to)) }));
  }) as typeof fetch;
  try {
    return { result: await run(), sent };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const ok = () => ({ status: "ok" });

Deno.test("wording: a name and what happened", () => {
  const text = (over: Partial<QueuedPush>) => {
    const { title, body } = pushContent(event(over));
    return `${title}: ${body}`;
  };
  assertEquals(text({}), "Marko: sent you a message");
  assertEquals(text({ kind: "group_message", group_name: "Garaza" }), "Garaza: Marko sent a message");
  assertEquals(text({ kind: "follow" }), "Marko: started following you");
  assertEquals(text({ kind: "reaction", detail: "fire" }), "Marko: reacted 🔥 to your post");
  assertEquals(text({ kind: "reaction", detail: "new-one" }), "Marko: reacted to your post");
  assertEquals(text({ kind: "comment" }), "Marko: commented on your post");
});

Deno.test("messages from one person replace each other, within Apple's 64 bytes", () => {
  for (const kind of ["message", "group_message"] as const) {
    const { collapseId } = pushContent(event({ kind }));
    assert(collapseId && new TextEncoder().encode(collapseId).length <= 64);
  }
  assertEquals(pushContent(event({ kind: "comment" })).collapseId, undefined);
});

Deno.test("sends to every phone, with sound and the unread count", async () => {
  const { admin } = fakeAdmin([[event({ tokens: ["phone-1", "phone-2"] })]]);
  const { result, sent } = await withExpo(ok, () => sendQueuedPushes(admin));
  assertEquals(result, { sent: 2, failed: 0 });
  assertEquals(sent.map((m) => [m.to, m.badge, m.sound]), [["phone-1", 3, "default"], ["phone-2", 3, "default"]]);
  assertEquals(sent[0].data, { type: "message", userId: USER });
});

Deno.test("keeps going while full batches are waiting", async () => {
  const full = Array.from({ length: 100 }, (_, i) => event({ tokens: [`t${i}`] }));
  const { admin } = fakeAdmin([full, [event()]]);
  const { result } = await withExpo(ok, () => sendQueuedPushes(admin));
  assertEquals(result, { sent: 101, failed: 0 });
});

Deno.test("a dead phone is forgotten, the others still get theirs", async () => {
  const { admin, deleted } = fakeAdmin([[event({ tokens: ["dead", "alive"] })]]);
  const ticket = (to: string) => to === "dead" ? { status: "error", details: { error: "DeviceNotRegistered" } } : ok();
  const { result } = await withExpo(ticket, () => sendQueuedPushes(admin));
  assertEquals(result, { sent: 1, failed: 1 });
  assertEquals(deleted, ["dead"]);
});

Deno.test("nothing waiting, no request", async () => {
  const { admin } = fakeAdmin([]);
  const { result, sent } = await withExpo(ok, () => sendQueuedPushes(admin));
  assertEquals([result, sent.length], [{ sent: 0, failed: 0 }, 0]);
});
