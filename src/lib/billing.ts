import "server-only";
import { syncLicense } from "./appsumo";
import { forgetEntitlement } from "./entitlements";
import { dailyAnswers, isAddonLookup, isPromptsLookup, isTasksLookup, limitsFor, planOfLookup, PROMPT_STEP, type Extras } from "./plans";
import { adminClient } from "./serverAuth";
import { keyOf, stripe, StripeError, type Subscription } from "./stripe";

// Keeps each workspace's plan in step with its Stripe subscription.

const iso = (unix: number | null | undefined) => (unix ? new Date(unix * 1000).toISOString() : null);

/** Stripe's subscription states, as plan states. Null means leave the workspace as it is. */
function statusOf(s: string): "active" | "past_due" | "canceled" | null {
  if (s === "active" || s === "trialing") return "active";
  if (s === "past_due") return "past_due";
  if (s === "canceled" || s === "unpaid") return "canceled";
  return null; // incomplete or incomplete_expired: the first payment never went through, so it never opened a plan
}

/** Find the workspace a subscription belongs to. */
export async function workspaceOf(sub: Subscription) {
  const db = adminClient()!;
  if (sub.metadata?.workspace_id) return sub.metadata.workspace_id;
  const { data, error } = await db.from("workspaces").select("id").eq("stripe_customer_id", sub.customer).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.id as string | undefined) ?? null;
}

/** Write a subscription's plan, limits and dates to its workspace. */
export async function syncSubscription(sub: Subscription) {
  const db = adminClient();
  if (!db) throw new Error("Add SUPABASE_SECRET_KEY to the server's settings.");
  const ws = await workspaceOf(sub);
  if (!ws) return null;
  const status = statusOf(sub.status);
  if (!status) return ws;
  // The plan's item, and the extra-tasks (pricing v7) and extra-prompts (pricing v8) items when there are any.
  const item = sub.items.data.find((i) => !isAddonLookup(keyOf(i.price))) ?? sub.items.data[0];
  const tasksItem = sub.items.data.find((i) => isTasksLookup(keyOf(i.price)));
  const promptsItem = sub.items.data.find((i) => isPromptsLookup(keyOf(i.price)));
  const found = planOfLookup(item && keyOf(item.price));
  const { data: w, error: readError } = await db.from("workspaces").select("plan, extras, stripe_subscription_id").eq("id", ws).maybeSingle();
  if (readError) throw new Error(readError.message); // the plan and extras are written back below, so they must have been read
  // An older subscription changing or ending never undoes the workspace's current one.
  if (w?.stripe_subscription_id && w.stripe_subscription_id !== sub.id) {
    if (status === "canceled") return ws;
    const current = await findSubscription(w.stripe_subscription_id);
    if (current && statusOf(current.status) !== "canceled" && current.created > sub.created) return ws;
  }
  // A price with no Arrowsterr lookup key keeps the plan as it is, so nobody gets a plan they didn't pay for.
  if (!found && status !== "canceled") console.error(`Subscription ${sub.id} has a price with no Arrowsterr lookup key. Plan left as ${w?.plan ?? "trial"}.`);
  const plan = found?.plan ?? w?.plan ?? "trial";
  // A v5 or older price keeps its v5 limits and Starter's toolset pick. A v6 or v7 price keeps the v7 limits, and a v8
  // or v9 price its own ones. A v7 or v8 price opens what was ticked on the card (its mix). Prices from v7 on carry the extra
  // tasks bought with them, and from v8 on the extra prompts too.
  const extras = { ...((w?.extras ?? {}) as Extras) };
  if (found) {
    if (found.version < 6) extras.limitsFrom = "v5";
    else {
      if (found.version < 8) extras.limitsFrom = "v7";
      else if (found.version < 9) extras.limitsFrom = "v8";
      else if (found.version < 10) extras.limitsFrom = "v9";
      else delete extras.limitsFrom;
      delete extras.trackAt;
      if (found.mix === "both") delete extras.track;
      else extras.track = found.mix;
    }
    const steps = tasksItem?.quantity ?? 0;
    if (steps > 0) extras.tasks = steps;
    else delete extras.tasks;
    if (found.version >= 8) {
      const promptSteps = promptsItem?.quantity ?? 0;
      if (promptSteps > 0) extras.prompts = promptSteps * PROMPT_STEP.prompts;
      else delete extras.prompts;
    }
  }
  const limits = limitsFor(plan, extras);
  const { error } = await db
    .from("workspaces")
    .update({
      plan,
      extras,
      plan_status: status,
      stripe_customer_id: sub.customer,
      stripe_subscription_id: sub.id,
      billing_interval: found?.interval ?? null,
      billing_anchor: iso(sub.billing_cycle_anchor),
      period_end: iso(item?.current_period_end ?? sub.current_period_end),
      cancel_at: iso(sub.cancel_at),
      // Free days carried over from the trial: the day of the first payment. Only the trial plan is ever stopped by this date.
      trial_ends_at: found && sub.status === "trialing" ? iso(sub.trial_end) : null,
      brand_limit: limits.brands,
      prompt_limit: limits.prompts,
      daily_answer_limit: dailyAnswers(limits),
      seat_limit: limits.seats,
    })
    .eq("id", ws);
  if (error) throw new Error(error.message);
  forgetEntitlement(ws);
  // A lifetime license outlives a monthly plan that ends.
  if (status === "canceled") await syncLicense(db, ws);
  return ws;
}

export const getSubscription = (id: string) => stripe<Subscription>("GET", `subscriptions/${id}`);

/** Null only when Stripe says there's no such subscription. Any other error is thrown, so an outage never reads as "not paying". */
export const findSubscription = (id: string) =>
  getSubscription(id).catch((e) => {
    if (e instanceof StripeError && e.code === "resource_missing") return null;
    throw e;
  });

/** A live subscription Stripe has for this workspace that isn't saved here yet: its webhook is late, or was lost. */
export async function unsavedSubscription(ws: string, customer: string): Promise<Subscription | null> {
  const { data } = await stripe<{ data: Subscription[] }>("GET", "subscriptions", { customer, limit: 100 });
  return data.find((s) => s.metadata?.workspace_id === ws && ["active", "trialing", "past_due"].includes(s.status)) ?? null;
}

/** Close the plan Checkouts a customer left open, so paying in an old tab can't start a second subscription. */
export async function closeCheckouts(customer: string) {
  const { data } = await stripe<{ data: { id: string; mode: string }[] }>("GET", "checkout/sessions", { customer, status: "open", limit: 100 });
  for (const s of data) if (s.mode === "subscription") await stripe("POST", `checkout/sessions/${s.id}/expire`);
}
