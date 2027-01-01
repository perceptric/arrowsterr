// Money edge cases across billing: a lost or repeated Stripe answer must never bill twice, open a plan nobody paid
// for, close one that's paid, or mint tasks. The whole list is in docs/money-flows.md.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { register } from "node:module";
import { fakeDb, flaky } from "./fakeDb.ts";

process.env.SUPABASE_URL = "https://db.test";
process.env.SUPABASE_PUBLISHABLE_KEY = "test";
process.env.SUPABASE_SECRET_KEY = "test";
process.env.STRIPE_SECRET_KEY = "sk_test_x";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";
process.env.RESEND_API_KEY = "test";
register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;
type Call = { method: string; path: string; query: URLSearchParams; form: URLSearchParams };
let db = fakeDb();
let calls: Call[] = [];
let rpcs: { name: string; args: Row }[] = [];
let subs: Record<string, Row> = {}; // Stripe's subscriptions, by id
let live: Row[] = []; // what Stripe lists for the customer
let sessions: Row[] = []; // the customer's open Checkout sessions
let stripeDown = false;
let broken: Record<string, true> = {}; // tables that refuse new rows
let answers: Record<string, unknown> = {}; // what each database function returns

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const method = init?.method ?? "GET";
  if (url.host === "api.stripe.com") {
    const path = url.pathname.replace("/v1/", "");
    calls.push({ method, path, query: url.searchParams, form: new URLSearchParams(String(init?.body ?? "")) });
    if (path === "prices") {
      const key = url.searchParams.get("lookup_keys[0]");
      return Response.json({ data: [{ id: `price_${key}`, lookup_key: key }] });
    }
    if (path === "checkout/sessions") return Response.json(method === "GET" ? { data: sessions } : { url: "https://stripe.test/pay" });
    if (path.startsWith("checkout/sessions/") || path.startsWith("subscription_schedules/")) return Response.json({});
    if (path === "subscriptions") return Response.json({ data: live });
    if (stripeDown) return Response.json({ error: { message: "Try again" } }, { status: 503 });
    const sub = subs[path.split("/")[1]];
    return sub ? Response.json(sub) : Response.json({ error: { code: "resource_missing", message: "No such subscription" } }, { status: 404 });
  }
  // The customer's Ghost site: one page with no structured data.
  if (url.host === "blog.test") return Response.json(url.pathname.endsWith("/posts/") ? { posts: [{ id: "p1", title: "Hello", url: "https://blog.test/hello/", html: "<p>Hi</p>", updated_at: "2026-12-01T00:00:00.000Z" }] } : { pages: [] });
  if (url.host !== "db.test") return Response.json({ id: "email" });
  if (url.pathname.includes("/auth/")) return Response.json({ id: "u1", email: "sam@example.com" });
  const table = url.pathname.split("/").pop()!;
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (url.pathname.includes("/rpc/")) {
    rpcs.push({ name: table, args: body });
    return Response.json(table in answers ? answers[table] : true);
  }
  const rows = (db.tables[table] ??= []);
  const hit = rows.filter((r) => [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(r[k]) === v.slice(3)));
  if (method === "GET") return Response.json(hit);
  if (method === "PATCH") hit.forEach((r) => Object.assign(r, body));
  if (method === "POST" && table in broken) return Response.json({ message: "no room" }, { status: 400 });
  if (method === "POST") rows.push(...[body].flat());
  return new Response(null, { status: 204 });
}) as typeof fetch;

const checkout = await import("../src/app/api/billing/checkout/route.ts");
const pack = await import("../src/app/api/billing/pack/route.ts");
const webhook = await import("../src/app/api/billing/webhook/route.ts");
const { forgetEntitlement, take } = await import("../src/lib/entitlements.ts");
const { charge, metered, meteredRoute } = await import("../src/lib/meter.ts");
const portal = await import("../src/app/api/billing/portal/route.ts");
const track = await import("../src/app/api/billing/track/route.ts");
const { zippieTask } = await import("../src/lib/zippieTasksServer.ts");
const shop = await import("../src/app/api/shop/route.ts");
const { shopRunsPostJob } = await import("../src/lib/shopRunsServer.ts");
const { adminClient } = await import("../src/lib/serverAuth.ts");
const { preparePlay } = await import("../src/lib/plays.ts");

const DAY = 864e5;
const soon = () => new Date(Date.now() + 5 * DAY).toISOString();
const start = (ws: Row = {}) => {
  calls = [];
  rpcs = [];
  subs = {};
  live = [];
  sessions = [];
  stripeDown = false;
  answers = {};
  broken = {};
  forgetEntitlement("w1");
  db = fakeDb({
    workspaces: [{ id: "w1", name: "Acme", plan: "trial", plan_status: "trialing", trial_ends_at: soon(), extras: {}, stripe_customer_id: "cus_1", stripe_subscription_id: null, ...ws }],
    workspace_members: [{ workspace_id: "w1", user_id: "u1", role: "owner", email: "sam@example.com" }],
    stripe_events: [],
  });
};
const PAID = { plan: "scale", plan_status: "active", trial_ends_at: null, stripe_subscription_id: "sub_1" };
const ws = () => db.tables.workspaces[0];
const item = (id: string, key: string | null, more: Row = {}, price: Row = {}) => ({ id, price: { id: `p_${id}`, lookup_key: key, ...price }, quantity: 1, ...more });
const sub = (over: Row = {}): Row => ({ id: "sub_1", created: 10, schedule: null, customer: "cus_1", status: "active", metadata: { workspace_id: "w1" }, cancel_at: null, trial_end: null, billing_cycle_anchor: 1, items: { data: [item("si_1", "arrowsterr_v10_scale_month")] }, ...over });
const post = (route: { POST: (r: Request) => Promise<Response> }, body: Row) => route.POST(new Request("https://app.test/api/billing", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ workspaceId: "w1", ...body }) }));
const buy = (body: Row = {}) => post(checkout, { plan: "scale", interval: "month", ...body });
const opened = () => calls.filter((c) => c.method === "POST" && c.path === "checkout/sessions");
const changed = () => calls.find((c) => c.method === "POST" && c.path === "subscriptions/sub_1")?.form;
let n = 0;
async function send(type: string, object: Row) {
  const raw = JSON.stringify({ id: `evt_${++n}`, type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", "whsec_x").update(`${t}.${raw}`).digest("hex");
  return webhook.POST(new Request("https://app.test/api/billing/webhook", { method: "POST", body: raw, headers: { "stripe-signature": `t=${t},v1=${v1}` } }));
}
const refunds = () => rpcs.filter((r) => r.name === "give_back_tasks");

// ─────────────── buying a plan ───────────────

test("when Stripe can't be read, a paying customer never gets a second subscription", async () => {
  start(PAID);
  stripeDown = true;
  assert.equal((await buy()).status, 500);
  assert.equal(opened().length, 0);
});

test("a subscription Stripe has no record of still lets the customer buy again", async () => {
  start(PAID);
  assert.equal((await buy()).status, 200);
  assert.equal(opened().length, 1);
});

test("a plan paid for before its webhook lands is saved, not sold again", async () => {
  start();
  live = [sub()];
  assert.equal((await buy()).status, 409);
  assert.equal(opened().length, 0);
  assert.equal(ws().stripe_subscription_id, "sub_1");
  assert.equal(ws().plan, "scale");
});

test("another product's subscription on the same customer doesn't block a purchase", async () => {
  start();
  live = [sub({ metadata: {} }), sub({ metadata: { workspace_id: "w2" } })];
  assert.equal((await buy()).status, 200);
  assert.equal(opened().length, 1);
});

test("a new Checkout closes the plan Checkouts left open, and leaves task packs alone", async () => {
  start();
  sessions = [{ id: "cs_old", mode: "subscription" }, { id: "cs_pack", mode: "payment" }];
  assert.equal((await buy()).status, 200);
  assert.deepEqual(calls.filter((c) => c.path.endsWith("/expire")).map((c) => c.path), ["checkout/sessions/cs_old/expire"]);
});

test("an unpaid subscription is over: picking a plan opens Checkout", async () => {
  start({ ...PAID, plan_status: "canceled" });
  subs.sub_1 = sub({ status: "unpaid" });
  const res = await buy();
  assert.equal((await res.json()).url, "https://stripe.test/pay");
  assert.equal(changed(), undefined);
});

test("only admins reach billing", async () => {
  for (const route of [checkout, pack, portal, track]) {
    start(PAID);
    answers = { has_role: false };
    assert.equal((await post(route, { plan: "scale", pack: "t1k", track: "seo" })).status, 403);
    assert.equal(calls.length, 0);
  }
});

test("plans and quantities nobody can buy are refused before Stripe is asked", async () => {
  const bad: Row[] = [{ plan: "enterprise" }, { plan: "free" }, { plan: "trial" }, { plan: "nope" }, { tasks: -1 }, { tasks: 1.5 }, { tasks: 101 }, { tasks: "2" }, { tasks: null }, { prompts: -1 }, { prompts: 41 }];
  for (const b of bad) {
    start();
    assert.equal((await buy(b)).status, 400, JSON.stringify(b));
    assert.equal(calls.length, 0);
  }
  assert.equal((await post(pack, { pack: "t1" })).status, 400);
});

test("dropping an add-on removes its item, and a yearly switch moves every item to yearly prices", async () => {
  start({ ...PAID, extras: { tasks: 2, prompts: 50 } });
  subs.sub_1 = sub({ items: { data: [item("si_1", "arrowsterr_v10_scale_month"), item("si_t", "arrowsterr_v9_tasks_month", { quantity: 2 }), item("si_p", "arrowsterr_v9_prompts_month", { quantity: 2 })] } });
  assert.equal((await buy({ interval: "year", tasks: 0 })).status, 200);
  const f = changed()!;
  assert.equal(f.get("items[0][price]"), "price_arrowsterr_v10_scale_year");
  assert.equal(f.get("items[1][id]"), "si_t");
  assert.equal(f.get("items[1][deleted]"), "true");
  assert.equal(f.get("items[2][price]"), "price_arrowsterr_v9_prompts_year");
  assert.equal(f.get("items[2][quantity]"), "2");
});

test("picking a plan clears a downgrade scheduled in the portal and a planned cancel", async () => {
  start(PAID);
  subs.sub_1 = sub({ schedule: "sched_1" });
  await buy({ plan: "agency" });
  const paths = calls.filter((c) => c.method === "POST").map((c) => c.path);
  assert.deepEqual(paths, ["subscription_schedules/sched_1/release", "subscriptions/sub_1"]);
  assert.equal(changed()!.get("cancel_at_period_end"), "false");
});

test("a v5 Starter switches toolsets once a month, and other plans can't", async () => {
  start({ ...PAID, plan: "foundation", extras: { limitsFrom: "v5", track: "visibility" } });
  assert.equal((await post(track, { track: "seo" })).status, 200);
  assert.equal(ws().prompt_limit, 0);
  assert.equal((await post(track, { track: "visibility" })).status, 400);
  start({ ...PAID, extras: { limitsFrom: "v8", track: "visibility" } });
  assert.equal((await post(track, { track: "seo" })).status, 400);
});

// ─────────────── prices that lost their lookup key ───────────────

const MOVED = { data: [item("si_t", null, { quantity: 2 }, { metadata: { addon: "tasks", interval: "month", lookup_key: "arrowsterr_v9_tasks_month" } }), item("si_1", null, {}, { metadata: { plan: "scale", interval: "month", lookup_key: "arrowsterr_v10_scale_month" } })] };

test("extra tasks on a price that moved are kept", async () => {
  start({ ...PAID, extras: { tasks: 2 } });
  subs.sub_1 = sub({ items: MOVED });
  assert.equal((await send("customer.subscription.updated", subs.sub_1)).status, 200);
  assert.equal(ws().billing_interval, "month");
  assert.deepEqual(ws().extras, { tasks: 2 });
});

test("changing a plan with a moved add-on price swaps that item, never adds a second one", async () => {
  start({ ...PAID, extras: { tasks: 2 } });
  subs.sub_1 = sub({ items: MOVED });
  assert.equal((await buy()).status, 200);
  const f = changed()!;
  assert.equal(f.get("items[0][id]"), "si_1");
  assert.equal(f.get("items[1][id]"), "si_t");
  assert.equal(f.get("items[1][quantity]"), "2");
  assert.equal(f.get("items[2][price]"), null);
});

test("an add-on price moved before keys were kept is still known by its label", async () => {
  start({ ...PAID, extras: { tasks: 2 } });
  subs.sub_1 = sub({ items: { data: [item("si_1", "arrowsterr_v10_scale_month"), item("si_t", null, { quantity: 2 }, { metadata: { addon: "tasks", interval: "month" } })] } });
  await send("customer.subscription.updated", subs.sub_1);
  assert.deepEqual(ws().extras, { tasks: 2 });
});

// ─────────────── the webhook ───────────────

test("a first payment that never went through leaves the trial running", async () => {
  start();
  const trial = { ...ws() };
  subs.sub_1 = sub({ status: "incomplete_expired" });
  assert.equal((await send("customer.subscription.updated", subs.sub_1)).status, 200);
  assert.deepEqual(ws(), trial);
});

test("an older subscription can't take over while Stripe can't be read", async () => {
  start({ ...PAID, stripe_subscription_id: "sub_2" });
  stripeDown = true;
  // "deleted" events carry the subscription, so any read here is of the current one.
  const { syncSubscription } = await import("../src/lib/billing.ts");
  await assert.rejects(syncSubscription(sub({ created: 5, items: { data: [item("si_1", "arrowsterr_v10_foundation_month")] } }) as never));
  assert.equal(ws().stripe_subscription_id, "sub_2");
  assert.equal(ws().plan, "scale");
});

test("welcome back waits for the payment", async () => {
  start({ trial_ends_at: new Date(Date.now() - DAY).toISOString() });
  subs.sub_1 = sub({ status: "incomplete" });
  await send("customer.subscription.created", subs.sub_1);
  assert.ok(!(db.tables.email_log ?? []).some((r) => r.kind === "welcomeback"));
  subs.sub_1 = sub();
  await send("checkout.session.completed", { mode: "subscription", subscription: "sub_1", customer: "cus_1", client_reference_id: "w1" });
  assert.ok(db.tables.email_log.some((r) => r.kind === "welcomeback"));
});

test("a forged, unsigned or old webhook is refused", async () => {
  start();
  const raw = JSON.stringify({ id: "evt_x", type: "checkout.session.completed", data: { object: PACK } });
  const sign = (t: number, secret: string) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}`;
  const now = Math.floor(Date.now() / 1000);
  const headers: Record<string, string>[] = [{}, { "stripe-signature": sign(now, "whsec_wrong") }, { "stripe-signature": sign(now - 3600, "whsec_x") }, { "stripe-signature": "t=,v1=" }];
  for (const h of headers) assert.equal((await webhook.POST(new Request("https://app.test/x", { method: "POST", body: raw, headers: h }))).status, 400);
  assert.equal(rpcs.length, 0);
});

test("an old subscription ending never closes the current one, and the current one ending does", async () => {
  start({ ...PAID, stripe_subscription_id: "sub_2" });
  await send("customer.subscription.deleted", sub({ status: "canceled" }));
  assert.equal(ws().plan_status, "active");
  await send("customer.subscription.deleted", sub({ id: "sub_2", status: "canceled" }));
  assert.equal(ws().plan_status, "canceled");
});

test("a price that isn't ours keeps the plan and its extras", async () => {
  start({ ...PAID, plan: "enterprise", extras: { brands: 3 } });
  subs.sub_1 = sub({ items: { data: [item("si_1", null)] } });
  await send("invoice.paid", { id: "in_1", parent: { subscription_details: { subscription: "sub_1" } } });
  assert.equal(ws().plan, "enterprise");
  assert.deepEqual(ws().extras, { brands: 3 });
});

// ─────────────── task packs ───────────────

const PACK = { id: "cs_1", mode: "payment", amount_total: 1200, metadata: { kind: "task_pack", workspace_id: "w1", tasks: "1000" } };
const added = () => rpcs.filter((r) => r.name === "add_task_pack").length;

test("a pack paid by bank debit is added when the money arrives, and never before", async () => {
  start(PAID);
  await send("checkout.session.completed", { ...PACK, payment_status: "unpaid" });
  assert.equal(added(), 0);
  await send("checkout.session.async_payment_succeeded", { ...PACK, payment_status: "paid" });
  assert.equal(added(), 1);
});

test("a read-only workspace isn't sold tasks it can't use", async () => {
  start({ trial_ends_at: new Date(Date.now() - DAY).toISOString() });
  assert.equal((await post(pack, { pack: "t1k" })).status, 402);
  assert.equal(opened().length, 0);
  start(PAID);
  assert.equal((await post(pack, { pack: "t1k" })).status, 200);
});

// ─────────────── taking and handing back tasks ───────────────

const call = (route: (r: Request) => Promise<Response>) => route(new Request("https://app.test/x", { method: "POST", body: JSON.stringify({ workspaceId: "w1" }) }));

test("a route that hands its tasks back and then fails hands them back once", async () => {
  start(PAID);
  answers = { take_tasks: 10 }; // all 10 came from a pack
  await call(meteredRoute("x", async () => {
    const took = await take("w1", "tasks", 10, { refundIfFree: false });
    if (took.ok) await took.giveBack();
    return Response.json({}, { status: 500 });
  }));
  assert.equal(refunds().length, 1);
  assert.equal(refunds()[0].args.p_pack_n, 10);
});

test("tasks come back when a route fails or spends nothing, and stay taken when it paid", async () => {
  const run = async (status: number, usd: number) => {
    start(PAID);
    answers = { take_tasks: 0 };
    await call(meteredRoute("x", async () => {
      await take("w1", "tasks", 10);
      charge("claude", usd);
      return Response.json({}, { status });
    }));
    return refunds().length;
  };
  assert.equal(await run(200, 0.01), 0);
  assert.equal(await run(200, 0), 1);
  assert.equal(await run(500, 0.01), 1);
});

test("handing back twice at the same moment counts once", async () => {
  start(PAID);
  answers = { take_tasks: 0 };
  await metered("w1", "job", async () => {
    const took = await take("w1", "tasks", 5);
    if (took.ok) await Promise.all([took.giveBack(), took.giveBack()]);
  });
  assert.equal(refunds().length, 1);
});

test("an automation whose Ask step can't start hands its tasks back", async () => {
  start(PAID);
  answers = { take_tasks: 0 };
  process.env.ANTHROPIC_API_KEY = "test";
  const mem = fakeDb({
    automation_runs: [{ id: "r1", task_id: "t1", workspace_id: "w1", status: "queued", step: 0, steps: [{ id: "a", type: "ask", prompt: "Hi", skill: null }], log: [], created_by: "u1", thread_id: null, event: null, payload: null }],
    zippie_tasks: [{ id: "t1", workspace_id: "w1", name: "Weekly", created_by: "u1", brand_id: null, timezone: "UTC" }],
    workspace_members: [{ workspace_id: "w1", user_id: "u1", role: "owner" }],
  });
  await zippieTask(flaky(mem, (table, op) => table === "ask_threads" && op === "insert") as never, { id: 1, payload: { runId: "r1" } } as never);
  assert.equal(mem.tables.automation_runs[0].status, "failed");
  assert.equal(refunds().length, 1);
});

test("website fixes hand their tasks back when they can't be saved, and keep them when they are", async () => {
  const run = async (saves: boolean) => {
    start(PAID);
    answers = { take_tasks: 1 }; // the fix's 1 task came from a pack
    const mem = fakeDb({
      change_sets: [{ id: "s1", workspace_id: "w1", connection_id: "c1", play: "schema", options: {}, status: "working" }],
      cms_connections: [{ id: "c1", workspace_id: "w1", kind: "ghost", name: "Blog", brand_id: null, config: { siteUrl: "https://blog.test", adminKey: "id:abcd" } }],
      brands: [{ id: "b1", workspace_id: "w1", name: "Acme", domain: "blog.test", prompts: [] }],
    });
    await preparePlay(flaky(mem, (table, op) => !saves && table === "changes" && op === "insert") as never, "s1");
    assert.equal(rpcs.filter((r) => r.name === "take_tasks").length, 1, String(mem.tables.change_sets[0].error));
    return { status: mem.tables.change_sets[0].status, saved: (mem.tables.changes ?? []).length, back: refunds().map((r) => [r.args.p_plan_n, r.args.p_pack_n]) };
  };
  assert.deepEqual(await run(false), { status: "failed", saved: 0, back: [[0, 1]] });
  assert.deepEqual(await run(true), { status: "ready", saved: 1, back: [] });
});

// ─────────────── AI Shopping ───────────────

const taken = () => rpcs.filter((r) => r.name === "take_tasks").map((r) => r.args.p_n);
const shopping = (prompts: number) => {
  start(PAID);
  answers = { take_tasks: 0 };
  db.tables.brands = [{ id: "b1", workspace_id: "w1", name: "Acme" }];
  db.tables.shop_prompts = Array.from({ length: prompts }, (_, i) => ({ id: `q${i}`, brand_id: "b1", prompt: `best shoes ${i}`, active: true }));
  db.tables.shop_runs = [];
};
const sample = (n: number) => shopRunsPostJob(adminClient()!, { id: 1, payload: { brandId: "b1", day: "2027-01-02", sample: n } } as never);

test("a shopping prompt takes 1 task a day over its two samples, once each however often the job runs", async () => {
  shopping(3);
  await sample(1);
  await sample(1); // the job runs again
  await sample(2);
  assert.deepEqual(taken(), [2, 1]);
  assert.equal(db.tables.shop_runs.length, 12); // 3 prompts, 2 AIs, 2 samples
  assert.ok(rpcs.some((r) => r.name === "take_brand_tasks" && r.args.p_brand === "b1"));
});

test("a shopping sample without enough tasks doesn't run, and one that can't be saved hands its tasks back", async () => {
  shopping(3);
  answers.take_tasks = -1;
  await sample(1);
  assert.equal(db.tables.shop_runs.length, 0);

  shopping(3);
  broken.shop_runs = true;
  await assert.rejects(sample(1), /no room/);
  assert.equal(refunds().length, 1);
});

test("a shopping deep check takes 5 tasks, and doesn't start without them", async () => {
  shopping(1);
  const deep = () => post(shop, { action: "deep", brandId: "b1", promptId: "q0", engine: "gpt" });
  assert.equal((await deep()).status, 200);
  assert.deepEqual(taken(), [5]);
  assert.equal(db.tables.shop_runs.length, 20);

  shopping(1);
  answers.take_tasks = -1;
  assert.equal((await deep()).status, 429);
  assert.equal(db.tables.shop_runs.length, 0);
});

test("the shopping report says when too few tasks are left for the next checks", async () => {
  const paused = async () => ((await (await post(shop, { action: "report", brandId: "b1" })).json()) as { paused: boolean }).paused;
  shopping(3);
  assert.equal(await paused(), false);
  const { periodOf } = await import("../src/lib/plans.ts");
  db.tables.usage_counters = [{ workspace_id: "w1", metric: "tasks", period: periodOf("tasks"), used: 1_000_000 }];
  assert.equal(await paused(), true);
  db.tables.usage_counters = [];
  db.tables.brand_settings = [{ brand_id: "b1", task_limit: 1 }];
  assert.equal(await paused(), true);
});
