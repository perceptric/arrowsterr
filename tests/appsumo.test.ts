// Lifetime plans sold on AppSumo (docs/appsumo.md): the six tiers, the signed webhook, and putting a license on a workspace.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { register } from "node:module";
import { canTakeLicense, dailyAnswers, isLifetime, LADDER, LIFETIME, limitsFor, nextPlan, PLANS, reportLimits, SELF_SERVE } from "../src/lib/plans.ts";
import { fakeDb } from "./fakeDb.ts";

process.env.SUPABASE_URL = "https://db.test";
process.env.SUPABASE_PUBLISHABLE_KEY = "test";
process.env.SUPABASE_SECRET_KEY = "test";
process.env.APP_URL = "https://app.test";
const KEY = "c73455d8-0f64-4354-bd64-1f454a227104";
process.env.APPSUMO_PRIVATE_KEY = KEY;
process.env.APPSUMO_CLIENT_ID = "id";
process.env.APPSUMO_CLIENT_SECRET = "secret";
register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;
let db = fakeDb();
let events: Row[] = [];
let down = false;
let tokenAsk: URLSearchParams | null = null;
let license: Row = {};

// The database, Supabase's sign-in and AppSumo, answered here. The rules for order, repeats and tier changes live in
// supabase/124_appsumo.sql, so appsumo_event only saves the row those rules would end on.
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  if (url.pathname === "/openid/token/") {
    tokenAsk = init!.body as URLSearchParams;
    return Response.json(tokenAsk.get("code") === "good" ? { access_token: "t" } : { error: "invalid_grant" });
  }
  if (url.pathname === "/openid/license_key/") return Response.json(license);
  if (url.pathname.endsWith("/auth/v1/user")) return Response.json({ id: "u1" });
  const table = url.pathname.split("/").pop()!;
  if (table === "has_role") return Response.json(true);
  if (down) return Response.json({ message: "database is down", code: "57P03" }, { status: 400 });
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (table === "appsumo_event") {
    events.push(body);
    const rows = db.tables.appsumo_licenses;
    const prev = rows.find((r) => r.license_key === body.p_prev);
    let row = rows.find((r) => r.license_key === body.p_key);
    if (!row) rows.push((row = { license_key: body.p_key, workspace_id: prev?.workspace_id ?? null, test: body.p_test }));
    Object.assign(row, { tier: body.p_tier, event_at: body.p_at, status: body.p_event === "deactivate" ? "deactivated" : "active" });
    if (prev) prev.status = "deactivated";
    return Response.json(row.workspace_id ?? null);
  }
  const rows = (db.tables[table] ??= []);
  const ok = (r: Row, k: string, v: string) => (v.startsWith("eq.") ? String(r[k]) === v.slice(3) : v.startsWith("neq.") ? String(r[k]) !== v.slice(4) : v === "is.null" ? r[k] == null : true);
  const hit = rows.filter((r) => [...url.searchParams].every(([k, v]) => ok(r, k, v)));
  if (init?.method === "PATCH") hit.forEach((r) => Object.assign(r, body));
  return Response.json(hit);
}) as typeof fetch;

const { claimFor, readClaim, signedByAppSumo, tierOf } = await import("../src/lib/appsumo.ts");
const { POST: webhook } = await import("../src/app/api/appsumo/webhook/route.ts");
const { POST: arrive } = await import("../src/app/api/appsumo/license/route.ts");
const { POST: activate } = await import("../src/app/api/appsumo/activate/route.ts");
const { POST: pickEngines } = await import("../src/app/api/billing/engines/route.ts");
const { POST: checkout } = await import("../src/app/api/billing/checkout/route.ts");

const start = (ws: Row = {}, licenses: Row[] = []) => {
  events = [];
  down = false;
  db = fakeDb({ workspaces: [{ id: "w1", plan: "trial", plan_status: "trialing", trial_ends_at: null, extras: {}, ...ws }], appsumo_licenses: licenses });
};
const ws = () => db.tables.workspaces[0];
const lic = (key: string, more: Row = {}) => ({ license_key: key, workspace_id: null, status: "active", tier: 1, test: false, event_at: 1, ...more });
function send(body: Row, opts: { at?: number; key?: string } = {}) {
  const raw = JSON.stringify({ created_at: 1, tier: 1, ...body });
  const at = String(opts.at ?? Date.now());
  const sig = createHmac("sha256", opts.key ?? KEY).update(at + raw).digest("hex");
  return webhook(new Request("https://app.test/api/appsumo/webhook", { method: "POST", body: raw, headers: { "X-Appsumo-Timestamp": at, "X-Appsumo-Signature": sig } }));
}
const post = (route: (r: Request) => Promise<Response>, body: Row) => route(new Request("https://app.test/x", { method: "POST", body: JSON.stringify({ workspaceId: "w1", ...body }), headers: { Authorization: "Bearer t" } }));

test("the six tiers are the ones agreed for the listing", () => {
  const rows = LIFETIME.map((id) => [PLANS[id].price, PLANS[id].brands, PLANS[id].seats, PLANS[id].prompts, PLANS[id].tasksPerMonth, PLANS[id].tasksPerMonth / PLANS[id].articleTasks]);
  assert.deepEqual(rows, [
    [59, 1, 1, 10, 400, 2],
    [149, 2, 3, 25, 1_000, 5],
    [299, 5, 6, 60, 2_000, 10],
    [549, 10, 10, 120, 4_000, 20],
    [859, 15, 20, 240, 6_000, 30],
    [1349, 25, 30, 400, 8_000, 40],
  ]);
  for (const id of LIFETIME) {
    assert.equal(PLANS[id].checkEvery, 7);
    assert.equal(PLANS[id].mcp, true);
    assert.equal(reportLimits(id).whiteLabel, true);
    assert.equal(nextPlan(id), null, "no monthly plan to boost to");
    assert.ok(!SELF_SERVE.includes(id) && !LADDER.includes(id), "never on a pricing page or in checkout");
  }
});

test("tier 1 checks ChatGPT, and the others 3 AIs of their own choice", () => {
  assert.deepEqual(limitsFor("lifetime1", { engines: ["Claude"] }).engines, ["ChatGPT"]);
  assert.equal(limitsFor("lifetime2").engines!.length, 3);
  const picked = limitsFor("lifetime2", { engines: ["Claude", "Perplexity", "AI Mode", "Gemini"] });
  assert.deepEqual(picked.engines, ["Claude", "Perplexity", "AI Mode"]);
  assert.equal(dailyAnswers(picked), 75);
  assert.equal(limitsFor("scale", { engines: ["Claude"] }).engines, null, "monthly plans keep every AI");
});

test("a license only goes on a workspace with nothing to lose", () => {
  const w = (plan: string, plan_status: string) => canTakeLicense({ plan: plan as "trial", plan_status, trial_ends_at: null });
  assert.deepEqual([w("trial", "trialing"), w("free", "active"), w("scale", "canceled"), w("lifetime1", "canceled")], [true, true, true, true]);
  assert.deepEqual([w("scale", "active"), w("scale", "past_due"), w("legacy", "active"), w("lifetime1", "active")], [false, false, false, false]);
});

test("AppSumo's own signature example passes, and anything changed, old or unsigned doesn't", async () => {
  const raw = Buffer.from('{"license_key":"3794577c-3dbc-11ec-9bbc-0242ac130002","event":"purchase","event_timestamp":1625165884119,"created_at":1625165884100,"license_status":"inactive","tier":1,"extra":{"reason":"Purchased by customer"}}');
  const at = 1625165884119;
  const sig = "461692dfb71bd544a78f38c5896886a7c3326611d55d15dc5f5231c6a377e5c3";
  assert.equal(signedByAppSumo(raw, String(at), sig, at), true);
  assert.equal(signedByAppSumo(Buffer.concat([raw, Buffer.from(" ")]), String(at), sig, at), false);
  assert.equal(signedByAppSumo(raw, String(at), sig, at + 300_001), false);
  assert.equal(signedByAppSumo(raw, String(at), null, at), false);
  start();
  assert.equal((await send({ license_key: "a", event: "activate" }, { key: "other" })).status, 401);
  assert.equal((await send({ license_key: "a", event: "activate" }, { at: Date.now() - 400_000 })).status, 401);
  assert.equal(events.length, 0);
});

test("with no private key set, nothing is accepted", () => {
  process.env.APPSUMO_PRIVATE_KEY = "";
  const sig = createHmac("sha256", "").update("1625165884119{}").digest("hex");
  assert.equal(signedByAppSumo(Buffer.from("{}"), "1625165884119", sig, 1625165884119), false);
  const until = Date.now() + 1000;
  assert.equal(readClaim(`k.${until}.${createHmac("sha256", "").update(`claim.k.${until}`).digest("hex")}`), null);
  process.env.APPSUMO_PRIVATE_KEY = KEY;
});

test("the plan's name decides the tier, then the number, and an unknown tier is refused", async () => {
  assert.equal(tierOf({ tier: 1, partner_plan_name: "Lifetime Tier 4" }), 4);
  assert.equal(tierOf({ tier: 3 }), 3);
  assert.equal(tierOf({ tier: 7 }), null);
  start();
  assert.equal((await send({ license_key: "a", event: "purchase", tier: 9 })).status, 422);
  assert.equal(events.length, 0);
});

test("an upgrade moves the workspace to the new tier and keeps its reset day and picks; a refund makes it read-only", async () => {
  start({ plan: "lifetime2", plan_status: "active", billing_anchor: "2026-01-05", extras: { engines: ["Claude", "Gemini", "AI Mode"] } }, [lic("old", { tier: 2, workspace_id: "w1" })]);
  const res = await send({ license_key: "new", prev_license_key: "old", event: "upgrade", tier: 4 });
  assert.deepEqual(await res.json(), { success: true, event: "upgrade" });
  assert.deepEqual([ws().plan, ws().brand_limit, ws().prompt_limit, ws().seat_limit, ws().daily_answer_limit, ws().billing_anchor], ["lifetime4", 10, 120, 10, 360, "2026-01-05"]);
  assert.deepEqual(ws().extras, { engines: ["Claude", "Gemini", "AI Mode"] });
  await send({ license_key: "old", event: "deactivate", tier: 2 });
  assert.deepEqual([ws().plan, ws().plan_status], ["lifetime4", "active"], "the old key's deactivate leaves the new one on");
  await send({ license_key: "new", event: "deactivate", tier: 4 });
  assert.deepEqual([ws().plan, ws().plan_status], ["lifetime4", "canceled"]);
});

test("a refund never touches a workspace that has since moved to a monthly plan", async () => {
  start({ plan: "scale", plan_status: "active" }, [lic("a", { workspace_id: "w1" })]);
  await send({ license_key: "a", event: "deactivate" });
  assert.deepEqual([ws().plan, ws().plan_status], ["scale", "active"]);
});

test("test events are saved and answered, and change no workspace", async () => {
  start({}, [lic("a", { workspace_id: "w1", test: true })]);
  assert.equal((await (await send({ license_key: "a", event: "activate", test: true })).json()).success, true);
  assert.equal(events[0].p_test, true);
  assert.equal(ws().plan, "trial");
});

test("AppSumo is told to try again when saving fails, and other events are answered", async () => {
  start();
  down = true;
  const failed = await send({ license_key: "a", event: "activate" });
  assert.equal(failed.status, 500);
  assert.equal((await failed.json()).success, undefined);
  assert.equal((await send({ license_key: "a", event: "renewed" })).status, 200);
});

test("the code from AppSumo becomes a claim, once, for a license nobody has", async () => {
  start({}, [lic("a")]);
  license = { license_key: "a", status: "active" };
  const { claim } = await (await post(arrive, { code: "good" })).json();
  assert.equal(readClaim(claim), "a");
  assert.equal(tokenAsk!.get("redirect_uri"), "https://app.test/appsumo");
  assert.equal((await post(arrive, { code: "used" })).status, 400);
  license = { license_key: "a", status: "deactivated" };
  assert.equal((await post(arrive, { code: "good" })).status, 400);
  license = { license_key: "a", status: "active" };
  db.tables.appsumo_licenses[0].workspace_id = "w1";
  assert.deepEqual(await (await post(arrive, { code: "good" })).json(), { linked: true });
});

test("a claim can't be made up, changed or used late", () => {
  const now = Date.now();
  const claim = claimFor("a", now);
  assert.equal(readClaim(claim, now), "a");
  assert.equal(readClaim(claim.replace(/^a/, "b"), now), null);
  assert.equal(readClaim(claim, now + 864e5 + 1), null);
  for (const bad of [undefined, "", "a", "a.b.c", `${claim}.x`]) assert.equal(readClaim(bad, now), null);
});

test("activating puts the license's plan on the workspace, and doing it twice is fine", async () => {
  start({ extras: { tasks: 3, engines: ["Claude"] } }, [lic("a", { tier: 3 })]);
  assert.equal((await post(activate, { claim: claimFor("a") })).status, 200);
  assert.deepEqual([ws().plan, ws().plan_status, ws().brand_limit, ws().trial_ends_at], ["lifetime3", "active", 5, null]);
  assert.deepEqual(ws().extras, { engines: ["Claude"] }, "add-ons from a monthly plan end with it");
  assert.ok(ws().billing_anchor);
  assert.equal(db.tables.appsumo_licenses[0].activated_by, "u1");
  assert.equal((await post(activate, { claim: claimFor("a") })).status, 200);
});

test("a license on another workspace, a refunded one, a test one and a paying workspace are refused", async () => {
  const tryIt = async (w: Row, l: Row | null) => {
    start(w, l ? [lic("a", l)] : []);
    const { status } = await post(activate, { claim: claimFor("a") });
    assert.ok(!isLifetime(ws().plan as "trial"));
    return status;
  };
  assert.equal(await tryIt({}, { workspace_id: "w2" }), 409);
  assert.equal(await tryIt({}, { status: "deactivated" }), 400);
  assert.equal(await tryIt({}, { test: true }), 400);
  assert.equal(await tryIt({ plan: "scale", plan_status: "active" }, {}), 409);
  assert.equal(await tryIt({}, null), 409, "AppSumo's webhook hasn't landed yet");
});

test("AI tools: exactly 3 real ones, on the plans that pick", async () => {
  start({ plan: "lifetime2", plan_status: "active" });
  assert.equal((await post(pickEngines, { engines: ["Claude", "Perplexity", "AI Mode"] })).status, 200);
  assert.deepEqual((ws().extras as Row).engines, ["Claude", "Perplexity", "AI Mode"]);
  for (const engines of [["Claude"], ["Claude", "Claude", "Gemini"], ["Claude", "Gemini", "Nope"], "Claude", undefined]) assert.equal((await post(pickEngines, { engines })).status, 400);
  start({ plan: "lifetime1", plan_status: "active" });
  assert.equal((await post(pickEngines, { engines: ["Claude", "Perplexity", "AI Mode"] })).status, 400);
});

test("a lifetime workspace can't start a monthly plan by accident", async () => {
  process.env.STRIPE_SECRET_KEY = "sk_test_x";
  start({ plan: "lifetime2", plan_status: "active" });
  assert.equal((await post(checkout, { plan: "scale" })).status, 409);
});
