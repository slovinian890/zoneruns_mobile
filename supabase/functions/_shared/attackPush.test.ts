// Run with: deno test --allow-env supabase/functions/_shared/attackPush.test.ts
// Expo is replaced by a fake, so nothing here reaches a real phone.

import { assert, assertEquals } from "jsr:@std/assert";
import { type AttackPush, attackMessage, attackPushContent, sendAttackPushes } from "./attackPush.ts";
import { ticketErrors } from "./expoPush.ts";

const RUN = "11111111-1111-4111-8111-111111111111";
const attack = (over: Partial<AttackPush> = {}): AttackPush => ({
  run_id: RUN,
  attacker_id: "attacker",
  attacker_name: "Marko",
  tiles_taken: 3,
  tiles_weakened: 0,
  place_label: "Tivoli Park",
  tokens: ["phone-1"],
  ...over,
});

/** Hands out one batch per claim, like claim_attack_pushes. */
function fakeAdmin(batches: AttackPush[][]) {
  const log = { claims: [] as string[], deleted: [] as string[] };
  const admin = {
    rpc: (name: string) => {
      log.claims.push(name);
      return Promise.resolve({ data: batches.shift() ?? [], error: null });
    },
    from: () => ({
      delete: () => ({
        in: (_: string, tokens: string[]) => {
          log.deleted.push(...tokens);
          return Promise.resolve({ error: null });
        },
      }),
    }),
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

// The same wording as the app's services/__tests__/notificationsService.test.ts.
Deno.test("wording: taken, weakened, or both", () => {
  assertEquals(attackMessage(attack()), "Marko took 3 of your tiles near Tivoli Park");
  assertEquals(attackMessage(attack({ tiles_taken: 0, tiles_weakened: 1, place_label: null })), "Marko weakened 1 of your tiles");
  assertEquals(
    attackMessage(attack({ tiles_taken: 1, tiles_weakened: 5 })),
    "Marko took 1 of your tiles and weakened 5 near Tivoli Park",
  );
});

Deno.test("one notification per run, within Apple's 64 bytes", () => {
  const { collapseId } = attackPushContent(attack());
  assert(collapseId!.includes(RUN));
  assert(new TextEncoder().encode(collapseId).length <= 64);
});

Deno.test("ticketErrors: reads failures Expo reports inside a 200", () => {
  const response = {
    data: [{ status: "ok", id: "1" }, { status: "error", message: "x", details: { error: "DeviceNotRegistered" } }],
  };
  assertEquals(ticketErrors(response, 3), [null, "DeviceNotRegistered", "no_ticket"]);
  assertEquals(ticketErrors(null, 1), ["no_ticket"]);
});

Deno.test("sends to every phone of every victim", async () => {
  const { admin, log } = fakeAdmin([[attack({ tokens: ["phone-1", "phone-2"] }), attack({ tokens: ["phone-3"] })]]);
  const { result, requests } = await withExpo(accepted, () => sendAttackPushes(admin));
  assertEquals(requests.map((r) => r.map((m) => m.to)), [["phone-1", "phone-2", "phone-3"]]);
  assertEquals(requests[0][0].title, "⚔️ Under attack!");
  assertEquals(result, { sent: 3, failed: 0 });
  assertEquals(log.claims, ["claim_attack_pushes"]);
});

Deno.test("a victim without a phone, or with alerts off, is skipped", async () => {
  const { admin } = fakeAdmin([[attack({ tokens: [] })]]);
  const { result, requests } = await withExpo(accepted, () => sendAttackPushes(admin));
  assertEquals([result, requests.length], [{ sent: 0, failed: 0 }, 0]);
});

Deno.test("a dead phone is forgotten", async () => {
  const { admin, log } = fakeAdmin([[attack({ tokens: ["dead", "alive"] })]]);
  const { result } = await withExpo(
    () => Response.json({ data: [{ status: "error", details: { error: "DeviceNotRegistered" } }, { status: "ok" }] }),
    () => sendAttackPushes(admin),
  );
  assertEquals(result, { sent: 1, failed: 1 });
  assertEquals(log.deleted, ["dead"]);
});

Deno.test("more than 100 alerts are collected in rounds", async () => {
  const full = Array.from({ length: 100 }, (_, i) => attack({ tokens: [`t${i}`] }));
  const { admin, log } = fakeAdmin([full, [attack({ tokens: ["last"] })]]);
  const { result, requests } = await withExpo(accepted, () => sendAttackPushes(admin));
  assertEquals(requests.map((r) => r.length), [100, 1]);
  assertEquals([result.sent, log.claims.length], [101, 2]);
});
