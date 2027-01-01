// The creator program's money and links (docs/creators.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeDb } from "./fakeDb.ts";
import { readVia, viaOfCookies, withoutVia } from "../src/lib/referral.ts";

process.env.STRIPE_SECRET_KEY = "sk_test_x";
delete process.env.CREATOR_PAYOUTS_EMAIL;
delete process.env.FREE_ALERT_EMAIL;
register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));

type Row = Record<string, unknown>;
let api: Record<string, unknown> = {}; // what Stripe answers, by path
globalThis.fetch = (async (input: RequestInfo | URL) => {
  const path = new URL(String(input)).pathname.replace("/v1/", "");
  return path in api ? Response.json(api[path]) : Response.json({ error: { message: "down" } }, { status: 503 });
}) as typeof fetch;
const { creditCreator, runCreators } = await import("../src/lib/creators.ts");

const DAY = 864e5;
const unix = (iso: string) => Date.parse(iso) / 1000;
const line = (key: string, amount: number, off = 0) => ({ amount, discount_amounts: off ? [{ amount: off }] : [], price: { id: key, lookup_key: key } });
const PRO = "arrowsterr_v10_scale_month";
const invoice = (id: string, at: string) => ({ id, created: unix(at), currency: "usd", amount_paid: 5900, status_transitions: { paid_at: unix(at) } });
const start = (earnings: Row[] = []) => fakeDb({ referrals: [{ workspace_id: "w1", creator: "anna" }], creators: [{ code: "anna", pct: 20, months: 12 }], creator_earnings: earnings });
type Db = ReturnType<typeof fakeDb>;
const credit = (db: Db, id: string, at: string, lines: unknown[], ws = "w1") => {
  api[`invoices/${id}/lines`] = { data: lines };
  return creditCreator(db as unknown as SupabaseClient, ws, invoice(id, at));
};
const rows = (db: Db) => db.tables.creator_earnings as Row[];

test("a creator earns their share of the plan, without add-ons and after discounts, once per invoice", async () => {
  const db = start();
  const { tasksLookupKey } = await import("../src/lib/plans.ts");
  const lines = [line(PRO, 5900, 900), line(tasksLookupKey("month"), 2000)];
  await credit(db, "in_1", "2027-02-01T10:00:00Z", lines);
  await credit(db, "in_1", "2027-02-01T10:00:00Z", lines);
  assert.equal(rows(db).length, 1);
  assert.deepEqual([rows(db)[0]!.plan_cents, rows(db)[0]!.cents], [5000, 1000]);
});

test("newer Stripe versions put only the price's id on a line", async () => {
  const db = start();
  api["prices/price_9"] = { id: "price_9", lookup_key: PRO };
  await credit(db, "in_1", "2027-02-01T10:00:00Z", [{ amount: 5900, pricing: { price_details: { price: "price_9" } } }]);
  assert.equal(rows(db)[0]!.cents, 1180);
});

test("nobody earns on a free trial's invoice, a workspace nobody sent, or add-ons alone", async () => {
  const db = start();
  await credit(db, "in_0", "2027-02-01T10:00:00Z", [line(PRO, 0)]);
  await credit(db, "in_2", "2027-02-01T10:00:00Z", [line(PRO, 5900)], "w2");
  await credit(db, "in_3", "2027-02-01T10:00:00Z", [line("arrowsterr_unknown", 5900)]);
  assert.equal(rows(db).length, 0);
});

test("a credit for a smaller plan takes its share back", async () => {
  const db = start();
  await credit(db, "in_1", "2027-02-01T10:00:00Z", [line(PRO, 5900)]);
  await credit(db, "in_2", "2027-02-11T10:00:00Z", [line(PRO, -4000), line("arrowsterr_v10_foundation_month", 2600)]);
  assert.equal(rows(db)[1]!.cents, -280);
});

test("twelve monthly payments count and the thirteenth doesn't, even when it lands a little early", async () => {
  const db = start();
  for (let m = 0; m < 12; m++) await credit(db, `in_${m}`, new Date(Date.UTC(2027, 1 + m, 1, 10)).toISOString(), [line(PRO, 5900)]);
  assert.equal(rows(db).length, 12);
  await credit(db, "in_12", "2028-02-01T08:00:00Z", [line(PRO, 5900)]);
  assert.equal(rows(db).length, 12);
});

const old = new Date(Date.now() - 31 * DAY).toISOString();
const held = (id: string, paid_at = old, cents = 1000) => ({ invoice_id: id, creator: "anna", workspace_id: "w1", paid_at, plan_cents: cents * 5, cents, status: "held" });

test("after 30 days a share is released, less what was refunded, and void when it was all refunded or disputed", async () => {
  const db = start([held("kept"), held("part"), held("gone"), held("fight"), held("new", new Date(Date.now() - 29 * DAY).toISOString()), held("credit", old, -280)]);
  const charge = (id: string, refunded: number, disputed = false) => {
    api[`invoices/${id}`] = { id, amount_paid: 5900 };
    api[`payment_intents/pi_${id}`] = { latest_charge: `ch_${id}` };
    api[`charges/ch_${id}`] = { amount: 5900, amount_refunded: refunded, disputed };
  };
  charge("kept", 0);
  charge("part", 2950);
  charge("gone", 5900);
  charge("fight", 0, true);
  api["invoices/credit"] = { id: "credit", amount_paid: 0 };
  // The invoice_payments answer is shared, so each invoice names its own payment the older way here.
  for (const id of ["kept", "part", "gone", "fight"]) (api[`invoices/${id}`] as Row).payment_intent = `pi_${id}`;
  await runCreators(db as unknown as SupabaseClient);
  assert.deepEqual(rows(db).map((r) => [r.invoice_id, r.status, r.cents]), [["kept", "owed", 1000], ["part", "owed", 500], ["gone", "void", 0], ["fight", "void", 0], ["new", "held", 1000], ["credit", "owed", -280]]);
});

test("newer Stripe versions list an invoice's payments on their own", async () => {
  const db = start([held("in_9")]);
  api["invoices/in_9"] = { id: "in_9", amount_paid: 5900 };
  api["invoice_payments"] = { data: [{ status: "paid", payment: { payment_intent: "pi_9" } }] };
  api["payment_intents/pi_9"] = { latest_charge: "ch_9" };
  api["charges/ch_9"] = { amount: 5900, amount_refunded: 5900, disputed: false };
  await runCreators(db as unknown as SupabaseClient);
  assert.equal(rows(db)[0]!.status, "void");
});

test("a payment Stripe can't be asked about stays on hold, and the others go on", async () => {
  api = { "invoices/b": { id: "b", amount_paid: 0 } };
  const db = start([held("a"), held("b")]);
  await runCreators(db as unknown as SupabaseClient);
  assert.deepEqual(rows(db).map((r) => r.status), ["held", "owed"]);
});

test("a link's code is read, cleaned and taken off the address, and the newest click wins", () => {
  assert.equal(readVia("?via=Anna&plan=scale"), "anna");
  assert.equal(readVia("?via=a;b"), null);
  assert.equal(readVia("?plan=scale"), null);
  assert.equal(withoutVia("?via=anna&plan=scale"), "?plan=scale");
  assert.equal(withoutVia("?via=anna"), "");
  assert.equal(viaOfCookies("x=1; aw_via=anna"), "anna");
  assert.equal(viaOfCookies("aw_via=anna; aw_via_signup=sam"), "sam");
  assert.equal(viaOfCookies("aw_via=<b>"), null);
});
