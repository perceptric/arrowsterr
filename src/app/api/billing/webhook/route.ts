import { getSubscription, syncSubscription, workspaceOf } from "@/lib/billing";
import { billingEmails, type Before } from "@/lib/billingEmails";
import { creditCreator } from "@/lib/creators";
import { forgetEntitlement } from "@/lib/entitlements";
import { adminClient } from "@/lib/serverAuth";
import { readEvent, type Subscription } from "@/lib/stripe";
import { errorResponse } from "@/lib/errorsServer";

// Stripe calls this on every billing change. In Stripe → Developers → Webhooks, add
// https://YOUR-APP/api/billing/webhook with the events below, and put its signing secret in STRIPE_WEBHOOK_SECRET.
const EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded", // a bank debit or transfer, days after its Checkout
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
]);

export async function POST(request: Request) {
  const raw = await request.text();
  const event = readEvent(raw, request.headers.get("stripe-signature"));
  if (!event) return Response.json({ error: "Bad signature." }, { status: 400 });
  if (!EVENTS.has(event.type)) return Response.json({ ok: true, skipped: event.type });
  const db = adminClient();
  if (!db) return Response.json({ error: "Add SUPABASE_SECRET_KEY to the server's settings." }, { status: 500 });

  // Stripe resends an event until it gets a 2xx. It's marked as handled only after its work is saved, so a crash halfway
  // never loses it. Everything below is safe to do twice, for two copies that arrive at once.
  const { data: seen, error: seenError } = await db.from("stripe_events").select("id").eq("id", event.id).maybeSingle();
  if (seenError) return errorResponse(seenError, "api/billing/webhook");
  if (seen) return Response.json({ ok: true, duplicate: true });
  const handled = async () => {
    const { error } = await db.from("stripe_events").insert({ id: event.id, type: event.type });
    if (error && error.code !== "23505") console.error(`Stripe event ${event.id} is done but wasn't marked:`, error.message);
    return Response.json({ ok: true });
  };

  try {
    const o = event.data.object;
    let subId: string | null = null;
    const session = event.type.startsWith("checkout.session.");
    if (session && o.mode === "payment") {
      // A task pack: add its tasks once it is paid. add_task_pack counts each Checkout once.
      const m = (o.metadata ?? {}) as Record<string, string>;
      if (m.kind === "task_pack" && o.payment_status === "paid" && m.workspace_id) {
        const { error } = await db.rpc("add_task_pack", { p_id: o.id, p_ws: m.workspace_id, p_tasks: Number(m.tasks), p_amount: Number(o.amount_total ?? 0) });
        if (error) throw new Error(error.message);
        forgetEntitlement(m.workspace_id);
      }
      return await handled();
    }
    if (session) {
      subId = (o.subscription as string | null) ?? null;
      const ws = (o.client_reference_id as string | null) ?? null;
      if (ws && o.customer) {
        const { error } = await db.from("workspaces").update({ stripe_customer_id: o.customer }).eq("id", ws);
        if (error) throw new Error(error.message);
      }
    } else if (event.type.startsWith("invoice.")) {
      const parent = o.parent as { subscription_details?: { subscription?: string } } | null;
      subId = (o.subscription as string | null) ?? parent?.subscription_details?.subscription ?? null;
    } else {
      subId = o.id as string;
    }
    // Always read the subscription fresh, so events that arrive out of order still leave the latest state.
    if (subId) {
      const sub: Subscription = event.type === "customer.subscription.deleted" ? (o as unknown as Subscription) : await getSubscription(subId);
      // The plan before this change, so "welcome back" knows the workspace was read-only.
      const ws = await workspaceOf(sub);
      const { data: was } = ws ? await db.from("workspaces").select("plan, plan_status, trial_ends_at").eq("id", ws).maybeSingle() : { data: null };
      await syncSubscription(sub);
      if (ws && event.type === "invoice.paid") await creditCreator(db, ws, o as Parameters<typeof creditCreator>[2]);
      await billingEmails(db, event.type, o as Record<string, unknown>, sub, ws, was as Before);
    }
    return await handled();
  } catch (e) {
    return errorResponse(e, "api/billing/webhook");
  }
}
