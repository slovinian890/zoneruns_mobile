// Run with: deno test --allow-env supabase/functions/_shared/attackPush.test.ts
// Expo is replaced by a fake, so nothing here reaches a real phone.

import { assertEquals } from "jsr:@std/assert";
import { attackMessage, type AttackRow, formatArea, sendAttackPushes, ticketErrors } from "./attackPush.ts";

const row = (over: Partial<AttackRow> = {}): AttackRow => ({
  id: "a1",
  victim_id: "victim",
  attacker_id: "attacker",
  attacker_username: "marko",
  attacker_display_name: "Marko",
  area_m2: 2341.8,
  place_label: "Tivoli Park",
  ...over,
});

/** Just the query shapes attackPush.ts uses. */
function fakeAdmin(attacks: AttackRow[], phones: { user_id: string; token: string }[]) {
  const log = { filters: [] as unknown[], pushed: [] as string[], deleted: [] as string[] };
  const admin = {
    from: (table: string) => {
      if (table === "push_tokens") {
        return {
          select: () => ({
            in: (_: string, ids: string[]) =>
              Promise.resolve({ data: phones.filter((p) => ids.includes(p.user_id)), error: null }),
          }),
          delete: () => ({
            in: (_: string, tokens: string[]) => {
              log.deleted.push(...tokens);
              return Promise.resolve({ error: null });
            },
          }),
        };
      }
      const query = {
        eq: (column: string, value: string) => {
          log.filters.push([column, value]);
          return query;
        },
        is: () => Promise.resolve({ data: attacks, error: null }),
      };
      return {
        select: () => query,
        update: () => ({
          in: (_: string, ids: string[]) => {
            log.pushed.push(...ids);
            return Promise.resolve({ error: null });
          },
        }),
      };
    },
  };
  // deno-lint-ignore no-explicit-any
  return { admin: admin as any, log };
}

async function withExpo<T>(reply: (messages: { to: string }[]) => Response, run: () => Promise<T>) {
  const realFetch = globalThis.fetch;
  const requests: { to: string; title: string; body: string }[][] = [];
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    const messages = JSON.parse(init.body as string);
    requests.push(messages);
    return Promise.resolve(reply(messages));
  }) as typeof fetch;
  try {
    return { result: await run(), requests };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const accepted = (messages: unknown[]) => Response.json({ data: messages.map((_, i) => ({ status: "ok", id: `${i}` })) });

Deno.test("message: English, with area and place", () => {
  assertEquals(attackMessage(row()).title, "⚔️ Under attack!");
  assertEquals(
    attackMessage(row()).body,
    "Marko just took 2,342 m² near Tivoli Park from you — and they're not stopping!",
  );
  assertEquals(
    attackMessage(row({ attacker_display_name: null, place_label: null })).body,
    "marko just took 2,342 m² from you — and they're not stopping!",
  );
  assertEquals(formatArea(25_000), "0.03 km²");
});

Deno.test("ticketErrors: reads failures Expo reports inside a 200", () => {
  const response = {
    data: [{ status: "ok", id: "1" }, { status: "error", message: "x", details: { error: "DeviceNotRegistered" } }],
  };
  assertEquals(ticketErrors(response, 3), [null, "DeviceNotRegistered", "no_ticket"]);
  assertEquals(ticketErrors(null, 1), ["no_ticket"]);
});

Deno.test("sends to every phone of the victim and marks the alert pushed", async () => {
  const { admin, log } = fakeAdmin([row()], [
    { user_id: "victim", token: "phone-1" },
    { user_id: "victim", token: "phone-2" },
    { user_id: "someone-else", token: "phone-3" },
  ]);
  const { result, requests } = await withExpo(accepted, () => sendAttackPushes(admin, "run", "attacker"));
  assertEquals(requests[0].map((m) => m.to), ["phone-1", "phone-2"]);
  assertEquals(result, { sent: 2, recipients: 2, errors: [] });
  assertEquals(log.pushed, ["a1"]);
  assertEquals(log.filters, [["run_id", "run"], ["attacker_id", "attacker"]]);
});

Deno.test("a dead phone is forgotten and its alert stays unsent", async () => {
  const { admin, log } = fakeAdmin([row(), row({ id: "a2", victim_id: "victim-2" })], [
    { user_id: "victim", token: "dead" },
    { user_id: "victim-2", token: "alive" },
  ]);
  const { result } = await withExpo(
    () => Response.json({ data: [{ status: "error", details: { error: "DeviceNotRegistered" } }, { status: "ok" }] }),
    () => sendAttackPushes(admin, "run", "attacker"),
  );
  assertEquals(result, { sent: 1, recipients: 2, errors: ["DeviceNotRegistered"] });
  assertEquals(log.pushed, ["a2"]);
  assertEquals(log.deleted, ["dead"]);
});

Deno.test("Expo being down loses nothing", async () => {
  const { admin, log } = fakeAdmin([row()], [{ user_id: "victim", token: "phone-1" }]);
  const { result } = await withExpo(
    () => new Response("nope", { status: 503 }),
    () => sendAttackPushes(admin, "run", "attacker"),
  );
  assertEquals(result, { sent: 0, recipients: 1, errors: ["http_503"] });
  assertEquals([log.pushed, log.deleted], [[], []]);
});

Deno.test("more than 100 phones are split into several requests", async () => {
  const phones = Array.from({ length: 230 }, (_, i) => ({ user_id: "victim", token: `t${i}` }));
  const { admin } = fakeAdmin([row()], phones);
  const { result, requests } = await withExpo(accepted, () => sendAttackPushes(admin, "run", "attacker"));
  assertEquals(requests.map((r) => r.length), [100, 100, 30]);
  assertEquals(result.sent, 230);
});

Deno.test("no attacks, no request", async () => {
  const { admin } = fakeAdmin([], []);
  const { result, requests } = await withExpo(accepted, () => sendAttackPushes(admin, "run", "attacker"));
  assertEquals([result.recipients, requests.length], [0, 0]);
});
