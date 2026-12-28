import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { appUrl } from "./emailKit";
import { beforeYouGoEmail, cardFailedEmail, welcomeBackEmail } from "./journeyEmails";
import { emailAdmins } from "./notify";
import { RESEARCH_ACTIONS, untriedInTrial } from "./nurturePlan";
import { effectivePlan, PLANS, type PlanId } from "./plans";
import type { Subscription } from "./stripe";

// The billing emails Arrowsterr sends itself (docs/email-flows-plan.md, section 3.7), from the Stripe webhook:
//   cardfailed    invoice.payment_failed, once per invoice
//   beforego      the subscription is set to end (cancel_at), once per end date
//   welcomeback   a read-only workspace (an ended trial or a canceled plan) pays again, once per subscription
// They're account emails, so they go to every owner and admin and can't be turned off. Stripe can send its own
// receipts and failed-payment emails too: turn those off in Stripe → Settings → Emails, so nobody gets both.

export type Before = { plan: PlanId; plan_status: string; trial_ends_at: string | null } | null;
type Obj = Record<string, unknown>;

async function once(db: SupabaseClient, ws: string, kind: string, period: string, send: () => Promise<boolean>) {
  const { error } = await db.from("email_log").insert({ workspace_id: ws, kind, period });
  if (error) return false;
  if (await send().catch(() => false)) return true;
  await db.from("email_log").delete().eq("workspace_id", ws).eq("kind", kind).eq("period", period);
  return false;
}

const money = (cents: unknown, currency: unknown) =>
  typeof cents === "number" ? new Intl.NumberFormat("en-US", { style: "currency", currency: String(currency || "usd").toUpperCase() }).format(cents / 100) : null;

/** Send whichever billing email this event calls for. Never throws: a failed email must not fail the webhook. */
export async function billingEmails(db: SupabaseClient, type: string, o: Obj, sub: Subscription | null, ws: string | null, before: Before) {
  if (!ws) return;
  try {
    const app = appUrl();
    const billing = `${app}/settings/billing`;
    const { data } = await db.from("workspaces").select("name, plan").eq("id", ws).maybeSingle();
    const w = data as { name: string; plan: PlanId } | null;
    if (!w) return;

    if (type === "invoice.payment_failed" && typeof o.id === "string") {
      const retry = typeof o.next_payment_attempt === "number" ? new Date(o.next_payment_attempt * 1000) : null;
      await once(db, ws, "cardfailed", o.id, () => emailAdmins(db, ws, (f) => cardFailedEmail({ workspace: w.name, amount: money(o.amount_due, o.currency), retry, url: billing }, f)));
      return;
    }
    if (type === "customer.subscription.updated" && sub?.cancel_at && sub.status !== "canceled") {
      await once(db, ws, "beforego", `${sub.id}:${sub.cancel_at}`, () => emailAdmins(db, ws, (f) => beforeYouGoEmail({ workspace: w.name, ends: new Date(sub.cancel_at! * 1000), url: billing }, f)));
      return;
    }
    const paid = type === "checkout.session.completed" || type === "customer.subscription.created";
    const wasReadOnly = before ? effectivePlan(before.plan, before.plan_status, before.trial_ends_at).status === "read_only" : false;
    if (paid && sub && ["active", "trialing"].includes(sub.status) && wasReadOnly) {
      const head = (table: string) => db.from(table).select("*", { count: "exact", head: true }).eq("workspace_id", ws);
      const [{ count: zippieChats }, { count: contentPlans }, { count: research }, { count: drafts }] = await Promise.all([
        head("ask_threads"),
        head("keyword_runs").neq("status", "failed"),
        head("cost_ledger").in("action", RESEARCH_ACTIONS),
        head("writer_drafts"),
      ]);
      const untried = untriedInTrial({ zippieChats: zippieChats ?? 0, contentPlans: contentPlans ?? 0, research: research ?? 0, drafts: drafts ?? 0 }, app)[0] ?? null;
      await once(db, ws, "welcomeback", sub.id, () => emailAdmins(db, ws, (f) => welcomeBackEmail({ workspace: w.name, plan: PLANS[w.plan]?.name ?? "your plan", untried, url: `${app}/home` }, f)));
    }
  } catch (e) {
    console.error(`Billing email for ${type} failed:`, e instanceof Error ? e.message : e);
  }
}
