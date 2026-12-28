// Picking a plan during the free trial keeps the free days left (api/billing/checkout, the webhook and the trial emails).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { register } from "node:module";
import { fakeDb } from "./fakeDb.ts";

process.env.SUPABASE_URL = "https://db.test";
process.env.SUPABASE_PUBLISHABLE_KEY = "test";
process.env.SUPABASE_SECRET_KEY = "test";
process.env.STRIPE_SECRET_KEY = "sk_test_x";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_x";
process.env.RESEND_API_KEY = "test";
register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));

const { firstChargeAt } = await import("../src/lib/plans.ts");

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const inFrom = (ms: number) => new Date(Date.now() + ms).toISOString();
const sec = (iso: string) => Math.floor(Date.parse(iso) / 1000);

type Row = Record<string, unknown>;
let db = fakeDb();
let sub: Row = {};
let calls: { method: string; path: string; form: URLSearchParams }[] = [];
let emails = 0;

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const method = init?.method ?? "GET";
  if (url.host === "api.stripe.com") {
    const path = url.pathname.replace("/v1/", "");
    calls.push({ method, path, form: new URLSearchParams(String(init?.body ?? "")) });
    if (path === "prices") return Response.json({ data: [{ id: `price_${url.searchParams.get("lookup_keys[0]")}` }] });
    if (path === "checkout/sessions") return Response.json({ url: "https://stripe.test/pay" });
    return Response.json(sub);
  }
  if (url.host !== "db.test") {
    emails++;
    return Response.json({ id: "email" });
  }
  if (url.pathname.includes("/auth/")) return Response.json({ id: "u1", email: "sam@example.com" });
  const table = url.pathname.split("/").pop()!;
  if (url.pathname.includes("/rpc/")) return Response.json(true);
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  const rows = (db.tables[table] ??= []);
  const hit = rows.filter((r) => [...url.searchParams].every(([k, v]) => !v.startsWith("eq.") || String(r[k]) === v.slice(3)));
  if (method === "GET") return Response.json(hit);
  if (method === "PATCH") hit.forEach((r) => Object.assign(r, body));
  if (method === "POST") rows.push(body);
  return new Response(null, { status: 204 });
}) as typeof fetch;

const checkout = await import("../src/app/api/billing/checkout/route.ts");
const webhook = await import("../src/app/api/billing/webhook/route.ts");
const { sendNudges } = await import("../src/lib/nudges.ts");
const { forgetEntitlement } = await import("../src/lib/entitlements.ts");

const start = (ws: Row) => {
  calls = [];
  emails = 0;
  forgetEntitlement("w1");
  db = fakeDb({
    workspaces: [{ id: "w1", name: "Acme", plan: "trial", plan_status: "trialing", trial_ends_at: null, extras: {}, stripe_customer_id: "cus_1", stripe_subscription_id: null, ...ws }],
    workspace_members: [{ workspace_id: "w1", user_id: "u1", role: "owner", email: "sam@example.com" }],
    stripe_events: [],
  });
};
const ws = () => db.tables.workspaces[0];
const buy = async (interval = "month") => {
  const res = await checkout.POST(new Request("https://app.test/api/billing/checkout", { method: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ workspaceId: "w1", plan: "scale", interval }) }));
  assert.equal(res.status, 200, await res.clone().text());
  return calls.find((c) => c.path === "checkout/sessions")?.form.get("subscription_data[trial_end]") ?? null;
};
const stripeSub = (over: Row = {}) => ({
  id: "sub_1", created: 1, schedule: null, customer: "cus_1", status: "trialing", metadata: { workspace_id: "w1" }, cancel_at: null, trial_end: null, billing_cycle_anchor: 1,
  items: { data: [{ id: "si_1", price: { id: "p", lookup_key: "arrowsterr_v10_scale_month" } }] }, ...over,
});
let n = 0;
async function send(type: string, object: Row) {
  const raw = JSON.stringify({ id: `evt_${++n}`, type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", "whsec_x").update(`${t}.${raw}`).digest("hex");
  const res = await webhook.POST(new Request("https://app.test/api/billing/webhook", { method: "POST", body: raw, headers: { "stripe-signature": `t=${t},v1=${v1}` } }));
  assert.equal(res.status, 200);
}

test("the first charge is at the trial's end, 49 hours out at the least, and never after the trial is over", () => {
  const now = Date.parse("2027-01-01T00:00:00Z");
  const at = (h: number) => new Date(now + h * HOUR).toISOString();
  const charge = (h: number, plan: "trial" | "scale" = "trial") => firstChargeAt(plan, at(h), now)?.toISOString() ?? null;
  assert.equal(charge(120), at(120));
  assert.equal(charge(49), at(49));
  assert.equal(charge(48), at(49));
  assert.equal(charge(1), at(49));
  assert.equal(charge(0), null);
  assert.equal(charge(-1), null);
  assert.equal(charge(120, "scale"), null);
  assert.equal(firstChargeAt("trial", null, now), null);
});

test("a plan picked on day 2 starts being charged when the trial ends", async () => {
  const ends = inFrom(5 * DAY);
  start({ trial_ends_at: ends });
  assert.equal(await buy(), String(sec(ends)));
});

test("in the last 48 hours, the first charge is 49 hours out", async () => {
  start({ trial_ends_at: inFrom(3 * HOUR) });
  const got = Number(await buy());
  assert.ok(Math.abs(got - (Date.now() + 49 * HOUR) / 1000) < 10);
});

test("a trial that's over, or a plan that was canceled, is charged right away", async () => {
  start({ trial_ends_at: inFrom(-DAY) });
  assert.equal(await buy(), null);
  sub = stripeSub({ status: "canceled" });
  start({ plan: "scale", plan_status: "canceled", stripe_subscription_id: "sub_1" });
  assert.equal(await buy(), null);
  // Even with a trial date still on the workspace, a second purchase gets no second trial.
  start({ trial_ends_at: inFrom(5 * DAY), stripe_subscription_id: "sub_1" });
  assert.equal(await buy(), null);
});

test("switching plans during the free days keeps them, and a paid plan gets none", async () => {
  const end = sec(inFrom(4 * DAY));
  sub = stripeSub({ trial_end: end });
  start({ plan: "foundation", plan_status: "active", trial_ends_at: inFrom(4 * DAY), stripe_subscription_id: "sub_1" });
  assert.equal(await buy("year"), null);
  const change = () => calls.find((c) => c.method === "POST" && c.path === "subscriptions/sub_1")!.form;
  assert.equal(change().get("trial_end"), String(end));
  sub = stripeSub({ status: "active", trial_end: 1 });
  start({ plan: "foundation", plan_status: "active", stripe_subscription_id: "sub_1" });
  await buy();
  assert.equal(change().get("trial_end"), null);
});

test("a trialing subscription opens the whole plan, then follows the payment", async () => {
  start({ trial_ends_at: inFrom(2 * DAY) });
  const end = sec(inFrom(2 * DAY));
  sub = stripeSub({ trial_end: end });
  await send("checkout.session.completed", { mode: "subscription", subscription: "sub_1", customer: "cus_1", client_reference_id: "w1" });
  await send("invoice.paid", { id: "in_1", subscription: "sub_1", amount_paid: 0, billing_reason: "subscription_create" });
  assert.equal(ws().plan, "scale");
  assert.equal(ws().plan_status, "active");
  assert.equal(sec(String(ws().trial_ends_at)), end);

  sub = stripeSub({ status: "active", trial_end: end });
  await send("customer.subscription.updated", sub);
  assert.equal(ws().plan_status, "active");
  assert.equal(ws().trial_ends_at, null);

  sub = stripeSub({ status: "past_due", trial_end: end });
  await send("customer.subscription.updated", sub);
  assert.equal(ws().plan_status, "past_due");

  await send("customer.subscription.deleted", stripeSub({ status: "canceled", trial_end: end }));
  assert.equal(ws().plan_status, "canceled");
  assert.equal(ws().trial_ends_at, null);
});

test("the 3 days left email goes to a trial, never to someone who picked a plan", async () => {
  const kinds = () => (db.tables.email_log ?? []).map((r) => r.kind);
  const row = { trial_ends_at: inFrom(2 * DAY), billing_anchor: null };
  start(row);
  await sendNudges(db as never);
  assert.ok(kinds().includes("trial3"));
  assert.equal(emails, 1);

  start({ ...row, plan: "scale", plan_status: "active", stripe_subscription_id: "sub_1" });
  await sendNudges(db as never);
  assert.ok(!kinds().includes("trial3"));

  // Picked while the sender was already going through its list: the list still says trial, the workspace doesn't.
  start({ ...row, plan: "scale", plan_status: "active", stripe_subscription_id: "sub_1" });
  const from = db.from;
  let stale = true;
  db.from = ((table: string) => {
    if (table !== "workspaces" || !stale) return from(table);
    stale = false;
    return { select: async () => ({ data: [{ id: "w1", name: "Acme", plan: "trial", trial_ends_at: row.trial_ends_at }], error: null }) };
  }) as unknown as typeof db.from;
  await sendNudges(db as never);
  assert.ok(!kinds().includes("trial3"));
});

test("a referred workspace's subscription carries its affiliate, and one that isn't has none", async () => {
  const sent = () => calls.find((c) => c.path === "checkout/sessions")!.form;
  start({});
  await buy();
  assert.equal(sent().get("subscription_data[metadata][affiliate]"), null);
  assert.equal(sent().get("allow_promotion_codes"), "true");
  start({});
  db.tables.workspace_referrals = [{ workspace_id: "w1", affiliate: "anna" }];
  await buy();
  assert.equal(sent().get("subscription_data[metadata][affiliate]"), "anna");
  assert.equal(sent().get("subscription_data[metadata][workspace_id]"), "w1");
});
