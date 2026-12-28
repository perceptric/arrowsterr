// Emails through Claritia (src/lib/claritia.ts): what is sent, what is tried again and under which key, and who may
// call back.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { beforeEach, test } from "node:test";
import { claritiaTakes, fromClaritia, senderOf, sendClaritia } from "../src/lib/claritia.ts";

const MAIL = { from: "Us <hi@us.com>", to: "b@them.com", subject: "Hi\nthere", html: "<p>Hi</p>" };
beforeEach(() => void (process.env.CLARITIA_API_KEY = "k1"));
const answers = (...list: (Response | Error)[]) => {
  const calls: { key: string; body: Record<string, unknown> }[] = [];
  const fetch = (async (_url: string, init: RequestInit) => {
    calls.push({ key: (init.headers as Record<string, string>).Authorization!, body: JSON.parse(String(init.body)) });
    const a = list.shift()!;
    if (a instanceof Error) throw a;
    return a;
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
};
const said = (status: number, body = "{}") => new Response(body, { status });

test("one email, with its sender apart and one line of subject", async () => {
  const a = answers(said(202, '{"status":"queued"}'));
  assert.deepEqual(await sendClaritia({ ...MAIL, replyTo: "r@us.com", attachments: [{ filename: "a.pdf", content: "aGk=" }] }, { key: "digest-1", fetch: a.fetch }), { sent: true });
  assert.equal(a.calls[0]!.key, "Bearer k1");
  assert.deepEqual(a.calls[0]!.body, {
    email: "product", to: "b@them.com", from: "hi@us.com", from_name: "Us", subject: "Hi there", html: "<p>Hi</p>", reply_to: "r@us.com",
    attachments: [{ filename: "a.pdf", content: "aGk=" }], retry_unclear: true, idempotency_key: "digest-1",
  });
});

test("a tip is marked optional and keeps its unsubscribe link", async () => {
  const a = answers(said(202));
  await sendClaritia({ ...MAIL, optional: true, headers: { "List-Unsubscribe": "<https://us.com/u>" } }, { fetch: a.fetch });
  const b = a.calls[0]!.body;
  assert.deepEqual([b.email, b.optional, b.retry_unclear, b.headers], ["tips", true, undefined, { "List-Unsubscribe": "<https://us.com/u>" }]);
});

test("no answer and a busy server are tried again under one key; a refusal isn't", async () => {
  const busy = answers(new Error("timeout"), said(503), said(429), said(202));
  assert.deepEqual(await sendClaritia(MAIL, { fetch: busy.fetch, waits: [0, 0, 0] }), { sent: true });
  assert.equal(new Set(busy.calls.map((c) => c.body.idempotency_key)).size, 1);
  const field = answers(said(422, '{"error":{"code":"invalid_fields"}}'));
  const f = await sendClaritia(MAIL, { fetch: field.fetch, waits: [0] });
  assert.ok(!f.sent && f.permanent && field.calls.length === 1);
  const wrongKey = answers(said(401));
  const k = await sendClaritia(MAIL, { fetch: wrongKey.fetch, waits: [0] });
  assert.ok(!k.sent && !k.permanent && wrongKey.calls.length === 1);
  const down = answers(said(500), said(500));
  assert.equal((await sendClaritia(MAIL, { fetch: down.fetch, waits: [0] })).sent, false);
});

test("nothing goes without a key", async () => {
  delete process.env.CLARITIA_API_KEY;
  const a = answers();
  assert.equal((await sendClaritia(MAIL, { fetch: a.fetch })).sent, false);
  assert.equal(a.calls.length, 0);
});

test("senders in every way they're written, and the files Claritia takes", () => {
  assert.deepEqual(senderOf('"Acme, Inc" <a@b.co>'), { address: "a@b.co", name: "Acme, Inc" });
  assert.deepEqual(senderOf("a@b.co"), { address: "a@b.co", name: "" });
  const file = (n: number) => ({ content: "x".repeat(n) });
  assert.equal(claritiaTakes([file(10)]), true);
  assert.equal(claritiaTakes(Array.from({ length: 6 }, () => file(1))), false);
  assert.equal(claritiaTakes([file(14_000_000)]), false);
});

test("only Claritia's own, fresh calls count", () => {
  const now = 1_800_000_000_000;
  const sign = (body: string, t = now / 1000, key = "s1") => `t=${t},v1=${createHmac("sha256", key).update(`${t}.${body}`).digest("hex")}`;
  assert.equal(fromClaritia("{}", sign("{}"), "s1", now), true);
  for (const h of [null, sign("{ }"), sign("{}", now / 1000 - 600), sign("{}", now / 1000, "s2"), "t=1,v1=00"]) assert.equal(fromClaritia("{}", h, "s1", now), false);
  assert.equal(fromClaritia("{}", sign("{}"), undefined, now), false);
});
