// Stripe's webhook (api/billing/webhook): an event counts as handled only once its work is saved.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { register } from "node:module";
import { fakeDb } from "./fakeDb.ts";

process.env.SUPABASE_URL = "https://db.test";
process.env.SUPABASE_SECRET_KEY = "test";
process.env.STRIPE_SECRET_KEY = "sk_test_x";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";
register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));

const SUB = { id: "sub_1", created: 1, schedule: null, customer: "cus_1", status: "active", metadata: {}, cancel_at: null, billing_cycle_anchor: 1, items: { data: [{ id: "si_1", price: { id: "price_1", lookup_key: null } }] } };
let db = fakeDb();
let fails: (table: string, method: string) => boolean = () => false;
const packs: unknown[] = [];

// The few database calls this route makes, answered from the stand-in tables.
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  if (url.host === "api.stripe.com") return Response.json(SUB);
  const table = url.pathname.split("/").pop()!;
  const method = init?.method ?? "GET";
  if (fails(table, method)) return Response.json({ message: "database is down", code: "57P03" }, { status: 400 });
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (table === "add_task_pack") return packs.push(body), Response.json(true);
  const rows = (db.tables[table] ??= []);
  const hit = rows.filter((r) => [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(r[k]) === v.slice(3)));
  if (method === "GET") return Response.json(hit);
  if (method === "PATCH") hit.forEach((r) => Object.assign(r, body));
  if (method === "DELETE") db.tables[table] = rows.filter((r) => !hit.includes(r));
  if (method === "POST") {
    if (rows.some((r) => r.id === body.id)) return Response.json({ message: "duplicate key", code: "23505" }, { status: 409 });
    rows.push(body);
  }
  return new Response(null, { status: 204 });
}) as typeof fetch;

const { POST } = await import("../src/app/api/billing/webhook/route.ts");

function send(type: string, object: Record<string, unknown>, id = "evt_1") {
  const raw = JSON.stringify({ id, type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", "whsec_x").update(`${t}.${raw}`).digest("hex");
  return POST(new Request("https://app.test/api/billing/webhook", { method: "POST", body: raw, headers: { "stripe-signature": `t=${t},v1=${v1}` } }));
}
const CHECKOUT = { mode: "subscription", subscription: "sub_1", customer: "cus_1", client_reference_id: "w1" };
const start = () => {
  fails = () => false;
  packs.length = 0;
  db = fakeDb({ workspaces: [{ id: "w1", plan: "foundation", plan_status: "canceled", extras: { note: "kept" }, stripe_customer_id: "cus_1" }], stripe_events: [] });
};
const ws = () => db.tables.workspaces[0];

test("an event is marked as handled after its work, never before", async () => {
  start();
  let markedAt: unknown = "never";
  fails = (table, method) => {
    if (table === "stripe_events" && method === "POST") markedAt = ws().plan_status;
    return false;
  };
  assert.equal((await send("checkout.session.completed", CHECKOUT)).status, 200);
  assert.equal(ws().plan_status, "active");
  assert.equal(markedAt, "active");
  assert.equal(db.tables.stripe_events.length, 1);
});

test("the same event again does nothing", async () => {
  start();
  await send("checkout.session.completed", CHECKOUT);
  ws().plan_status = "canceled";
  assert.equal((await send("checkout.session.completed", CHECKOUT)).status, 200);
  assert.equal(ws().plan_status, "canceled");
});

test("a task pack is added and marked once", async () => {
  start();
  const pack = { id: "cs_1", mode: "payment", payment_status: "paid", amount_total: 900, metadata: { kind: "task_pack", workspace_id: "w1", tasks: "500" } };
  await send("checkout.session.completed", pack);
  await send("checkout.session.completed", pack);
  assert.equal(packs.length, 1);
  assert.equal(db.tables.stripe_events.length, 1);
});

for (const [name, broken] of [
  ["the customer can't be looked up", (table: string, method: string) => table === "workspaces" && method === "GET"],
  ["the plan can't be saved", (table: string, method: string) => table === "workspaces" && method === "PATCH"],
  ["earlier events can't be read", (table: string, method: string) => table === "stripe_events" && method === "GET"],
] as const) {
  test(`when ${name}, Stripe is told to send the event again, and then it works`, async () => {
    start();
    fails = broken;
    assert.equal((await send("customer.subscription.updated", SUB)).status, 500);
    assert.equal(db.tables.stripe_events.length, 0);
    assert.deepEqual(ws().extras, { note: "kept" });
    fails = () => false;
    assert.equal((await send("customer.subscription.updated", SUB)).status, 200);
    assert.equal(ws().plan_status, "active");
  });
}

test("a failed read of the workspace never wipes its extras", async () => {
  start();
  fails = (table, method) => table === "workspaces" && method === "GET";
  assert.equal((await send("customer.subscription.updated", { ...SUB, metadata: { workspace_id: "w1" } })).status, 500);
  assert.deepEqual(ws().extras, { note: "kept" });
});
