import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DAY, readCache, writeCache } from "./cache";
import { sendBuilt } from "./email";
import { creatorPayoutsEmail } from "./emails";
import { planOfLookup } from "./plans";
import { keyOf, stripe, type Price } from "./stripe";

// The creator program's money (docs/creators.md, supabase/125_creators.sql). The webhook adds a row for each invoice a
// referred workspace pays, and the hourly job releases it after 30 days, less anything refunded.

const HOLD_DAYS = 30;

/** An invoice line. Older Stripe API versions put the whole price on it, newer ones only its id. */
type Line = { amount: number; discount_amounts?: { amount: number }[] | null; price?: Price | null; pricing?: { price_details?: { price?: string } } | null };
type Invoice = { id: string; created: number; currency: string; amount_paid: number; status_transitions?: { paid_at?: number | null }; charge?: string | null; payment_intent?: string | null };

/** What an invoice charges for the plan itself: after discounts, before tax, without add-ons. Credits count as minus. */
async function planCents(invoice: string): Promise<number> {
  const { data } = await stripe<{ data: Line[] }>("GET", `invoices/${invoice}/lines`, { limit: 100 });
  let sum = 0;
  for (const l of data) {
    const id = l.pricing?.price_details?.price;
    const price = l.price ?? (id ? await stripe<Price>("GET", `prices/${id}`) : null);
    if (price && planOfLookup(keyOf(price))) sum += l.amount - (l.discount_amounts ?? []).reduce((n, d) => n + d.amount, 0);
  }
  return sum;
}

/** Add what a creator earned on a paid invoice. Safe to call twice: an invoice has one row. */
export async function creditCreator(db: SupabaseClient, ws: string, invoice: Invoice) {
  const { data: ref, error } = await db.from("referrals").select("creator").eq("workspace_id", ws).maybeSingle();
  if (error) throw new Error(error.message);
  if (!ref) return;
  const plan = await planCents(invoice.id);
  if (!plan) return; // a free trial's $0 invoice, or add-ons only
  if (invoice.currency !== "usd") return console.error(`Invoice ${invoice.id} isn't in dollars. Add its creator's share by hand.`);
  const [{ data: creator, error: e1 }, { data: rows, error: e2 }] = await Promise.all([
    db.from("creators").select("pct, months").eq("code", ref.creator).maybeSingle(),
    db.from("creator_earnings").select("paid_at, cents").eq("workspace_id", ws),
  ]);
  if (e1 || e2 || !creator) throw new Error((e1 ?? e2)?.message ?? `No creator ${ref.creator}.`);
  const paidAt = new Date((invoice.status_transitions?.paid_at ?? invoice.created) * 1000);
  const first = (rows ?? []).filter((r) => r.cents > 0).map((r) => Date.parse(r.paid_at)).sort((a, b) => a - b)[0];
  if (first) {
    // Three days short of the year, since a renewal can be paid a little before or after the hour of the first payment.
    const end = new Date(first);
    end.setUTCMonth(end.getUTCMonth() + creator.months);
    if (paidAt.getTime() >= end.getTime() - 3 * DAY) return;
  }
  const row = { invoice_id: invoice.id, creator: ref.creator, workspace_id: ws, paid_at: paidAt.toISOString(), plan_cents: plan, cents: Math.round((plan * Number(creator.pct)) / 100) };
  const { error: saveError } = await db.from("creator_earnings").upsert(row, { onConflict: "invoice_id", ignoreDuplicates: true });
  if (saveError) throw new Error(saveError.message);
}

/** The share of an invoice the customer kept paying, from 1 down to 0 when it was refunded in full or disputed. */
async function keptShare(id: string): Promise<number> {
  const inv = await stripe<Invoice>("GET", `invoices/${id}`);
  if (!inv.amount_paid) return 1; // a credit, or paid from one
  let intent = inv.payment_intent;
  if (!intent && !inv.charge) {
    const { data } = await stripe<{ data: { status: string; payment: { payment_intent?: string } }[] }>("GET", "invoice_payments", { invoice: id, limit: 10 });
    intent = data.find((p) => p.status === "paid")?.payment.payment_intent;
  }
  const charge = inv.charge ?? (intent ? (await stripe<{ latest_charge: string | null }>("GET", `payment_intents/${intent}`)).latest_charge : null);
  if (!charge) return 1; // marked as paid by hand
  const c = await stripe<{ amount: number; amount_refunded: number; disputed: boolean }>("GET", `charges/${charge}`);
  return c.disputed ? 0 : 1 - c.amount_refunded / c.amount;
}

/** Release the earnings whose 30 days are up. One that can't be checked stays held and is tried again next time. */
async function release(db: SupabaseClient) {
  const before = new Date(Date.now() - HOLD_DAYS * DAY).toISOString();
  const { data, error } = await db.from("creator_earnings").select("invoice_id, cents").eq("status", "held").lt("paid_at", before).order("paid_at").limit(100);
  if (error) throw new Error(error.message);
  for (const e of data ?? []) {
    try {
      const cents = Math.round(e.cents * (await keptShare(e.invoice_id)));
      const { error: saveError } = await db.from("creator_earnings").update({ status: cents ? "owed" : "void", cents }).eq("invoice_id", e.invoice_id).eq("status", "held");
      if (saveError) throw new Error(saveError.message);
    } catch (err) {
      console.error(`Creator earnings for ${e.invoice_id} are still held:`, err instanceof Error ? err.message : err);
    }
  }
}

export type Payout = { code: string; name: string; payout_to: string | null; customers: number; held: number; owed: number; due: number };

/** Once an hour: release what's ready, and once a month email the team who to pay. */
export async function runCreators(db: SupabaseClient) {
  await release(db);
  const to = (process.env.CREATOR_PAYOUTS_EMAIL || process.env.FREE_ALERT_EMAIL || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!to.length) return;
  const month = new Date().toISOString().slice(0, 7);
  const key = `creators:payouts:${month}`;
  if ((await readCache(key, 40 * DAY)) !== undefined) return;
  const { data, error } = await db.from("creator_payouts").select("code, name, payout_to, customers, held, owed, due").order("due", { ascending: false });
  if (error) throw new Error(error.message);
  const rows = (data as Payout[]).map((r) => ({ ...r, held: Number(r.held), owed: Number(r.owed), due: Number(r.due) })).filter((r) => r.held || r.owed);
  if (rows.length && !(await sendBuilt(to, creatorPayoutsEmail({ month, rows }), undefined, { idempotencyKey: key }))) return;
  await writeCache(key, true);
}
