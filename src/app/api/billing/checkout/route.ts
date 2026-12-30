import { closeCheckouts, findSubscription, syncSubscription, unsavedSubscription } from "@/lib/billing";
import { firstChargeAt, isLifetime, isPromptsLookup, isTasksLookup, isAddonLookup, lookupKey, PROMPT_STEP, promptsLookupKey, promptStepsOf, SELF_SERVE, TASK_STEP, tasksLookupKey, type Extras, type Interval, type PlanId } from "@/lib/plans";
import { adminClient, requireRole } from "@/lib/serverAuth";
import { keyOf, originOf, priceFor, stripe, stripeReady, type Subscription } from "@/lib/stripe";
import { errorResponse } from "@/lib/errorsServer";

// Pick or change a plan. With no subscription yet, this opens Stripe Checkout.
// With one, it switches the plan at once and charges or credits the difference.
// Days left in the free trial stay free, for a first subscription only.
//   { workspaceId, plan, interval, tasks?: extra 1,000-task steps, prompts?: extra 25-prompt steps }
// Without tasks or prompts, the workspace keeps the extra steps it has. Every plan opens both toolsets, so an older
// one-toolset plan gets the other one here.
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const auth = await requireRole(request, body.workspaceId, "admin");
  if ("denied" in auth) return auth.denied;
  if (!stripeReady()) return Response.json({ error: "STRIPE_SECRET_KEY is not set on the server." }, { status: 500 });
  const db = adminClient();
  if (!db) return Response.json({ error: "Add SUPABASE_SECRET_KEY to the server's settings." }, { status: 500 });
  const plan = body.plan as PlanId;
  const interval: Interval = body.interval === "year" ? "year" : "month";
  if (!SELF_SERVE.includes(plan)) return Response.json({ error: "Pick Starter, Pro or Agency." }, { status: 400 });
  if (body.tasks !== undefined && !(Number.isInteger(body.tasks) && body.tasks >= 0 && body.tasks <= TASK_STEP.max)) return Response.json({ error: `Extra tasks go from 0 to ${TASK_STEP.max} steps.` }, { status: 400 });
  if (body.prompts !== undefined && !(Number.isInteger(body.prompts) && body.prompts >= 0 && body.prompts <= PROMPT_STEP.max)) return Response.json({ error: `Extra prompts go from 0 to ${PROMPT_STEP.max} steps.` }, { status: 400 });

  const { data: ws, error } = await db.from("workspaces").select("id, name, plan, plan_status, trial_ends_at, stripe_customer_id, stripe_subscription_id, extras").eq("id", body.workspaceId).maybeSingle();
  if (error || !ws) return errorResponse(error ?? new Error("Workspace not found."), "api/billing/checkout");
  if (isLifetime(ws.plan) && ws.plan_status !== "canceled") return Response.json({ error: "This workspace has a lifetime plan. Change its tier in your AppSumo account." }, { status: 409 });
  const extras = (ws.extras ?? {}) as Extras;
  const steps: number = body.tasks ?? Math.max(0, Math.floor(extras.tasks ?? 0));
  const promptSteps: number = body.prompts ?? promptStepsOf(extras);

  try {
    const price = await priceFor(lookupKey(plan, interval));
    const tasksPrice = steps > 0 ? await priceFor(tasksLookupKey(interval)) : null;
    const promptsPrice = promptSteps > 0 ? await priceFor(promptsLookupKey(interval)) : null;
    const origin = originOf(request);

    // Already paying: swap the prices on the live subscription.
    if (ws.stripe_subscription_id) {
      const sub = await findSubscription(ws.stripe_subscription_id);
      if (sub && !["canceled", "unpaid", "incomplete_expired"].includes(sub.status)) {
        const item = sub.items.data.find((i) => !isAddonLookup(keyOf(i.price))) ?? sub.items.data[0];
        const items: Record<string, unknown>[] = [{ id: item.id, price: price.id }];
        // Each add-on item is changed, removed or added to match the card.
        const addon = (have: { id: string } | undefined, want: { id: string } | null, quantity: number) => {
          if (have && want) items.push({ id: have.id, price: want.id, quantity });
          else if (have) items.push({ id: have.id, deleted: true });
          else if (want) items.push({ price: want.id, quantity });
        };
        addon(sub.items.data.find((i) => isTasksLookup(keyOf(i.price))), tasksPrice, steps);
        addon(sub.items.data.find((i) => isPromptsLookup(keyOf(i.price))), promptsPrice, promptSteps);
        // A downgrade scheduled from the billing portal would switch the plan back at the end of the period. Picking a plan here replaces it.
        const schedule = typeof sub.schedule === "string" ? sub.schedule : sub.schedule?.id;
        if (schedule) await stripe("POST", `subscription_schedules/${schedule}/release`);
        const updated = await stripe<Subscription>("POST", `subscriptions/${sub.id}`, {
          items,
          proration_behavior: "always_invoice",
          cancel_at_period_end: false,
          // Free days carried over from the trial stay, also when the billing period changes.
          trial_end: sub.status === "trialing" ? sub.trial_end : undefined,
          metadata: { workspace_id: ws.id },
        });
        await syncSubscription(updated);
        return Response.json({ changed: true, plan, tasks: steps, prompts: promptSteps });
      }
    }

    let customer = ws.stripe_customer_id as string | null;
    if (customer) {
      const paid = await unsavedSubscription(ws.id, customer);
      if (paid) {
        await syncSubscription(paid);
        return Response.json({ error: "This workspace already has a plan. Reload the page to see it or change it." }, { status: 409 });
      }
      await closeCheckouts(customer);
    } else {
      const { data: user } = await auth.sb.auth.getUser();
      const made = await stripe<{ id: string }>("POST", "customers", { email: user.user?.email, name: ws.name, metadata: { workspace_id: ws.id } }, `customer-${ws.id}`);
      customer = made.id;
      await db.from("workspaces").update({ stripe_customer_id: customer }).eq("id", ws.id);
    }
    const firstCharge = ws.stripe_subscription_id ? null : firstChargeAt(ws.plan, ws.trial_ends_at);
    const session = await stripe<{ url: string }>("POST", "checkout/sessions", {
      mode: "subscription",
      customer,
      client_reference_id: ws.id,
      line_items: [{ price: price.id, quantity: 1 }, ...(tasksPrice ? [{ price: tasksPrice.id, quantity: steps }] : []), ...(promptsPrice ? [{ price: promptsPrice.id, quantity: promptSteps }] : [])],
      allow_promotion_codes: true,
      billing_address_collection: "auto",
      customer_update: { address: "auto", name: "auto" },
      tax_id_collection: { enabled: true },
      subscription_data: { metadata: { workspace_id: ws.id }, trial_end: firstCharge ? Math.floor(firstCharge.getTime() / 1000) : undefined },
      metadata: { workspace_id: ws.id },
      success_url: `${origin}/billing?checkout=done`,
      cancel_url: `${origin}/billing`,
    });
    return Response.json({ url: session.url });
  } catch (e) {
    return errorResponse(e, "api/billing/checkout");
  }
}
