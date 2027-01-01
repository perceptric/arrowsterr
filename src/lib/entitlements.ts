import "server-only";
import { access, cycleEnd, effectivePlan, firstWith, limitsFor, TRACKS, METRICS, nextPlan, PLANS, periodOf, type Extras, type Metric, type Plan, type PlanId, type Track } from "./plans";
import { meterBrand, onRefund } from "./meter";
import { brandLimitReached, giveBackBrandTasks, takeBrandTasks } from "./brandTasks";
import { adminClient } from "./serverAuth";

// What a workspace may use right now, and the allowance checks every paid route runs.
// Counting needs the server's secret key. Without it, or before 015_billing.sql, nothing is blocked.

export type Entitlement = { plan: PlanId; status: string; limits: Plan; readOnly: boolean; trialEndsAt: string | null; periodEnd: string | null; anchor: string | null; credits: number; open: Record<Track, boolean> };

const cache = new Map<string, { at: number; e: Entitlement }>();

export async function entitlement(workspaceId: string): Promise<Entitlement> {
  const hit = cache.get(workspaceId);
  if (hit && Date.now() - hit.at < 60_000) return hit.e;
  const db = adminClient();
  const legacy: Entitlement = { plan: "legacy", status: "active", limits: PLANS.legacy, readOnly: false, trialEndsAt: null, periodEnd: null, anchor: null, credits: 0, open: { visibility: true, seo: true } };
  if (!db) return legacy;
  const { data, error } = await db.from("workspaces").select("*").eq("id", workspaceId).maybeSingle();
  if (error || !data?.plan) return legacy; // before 015_billing.sql
  const w = data as { plan: PlanId; plan_status: string; trial_ends_at: string | null; period_end: string | null; extras: Extras; billing_anchor?: string | null; task_credits?: number };
  // A trial that ended, or a canceled plan, goes read-only until someone picks a plan (pricing v7 has no Free plan).
  const now = effectivePlan(w.plan, w.plan_status, w.trial_ends_at);
  const e: Entitlement = {
    plan: now.plan,
    status: now.status,
    limits: limitsFor(now.plan, w.extras ?? {}),
    readOnly: now.status === "read_only",
    credits: Number(w.task_credits ?? 0),
    open: access(now.plan, w.extras?.track),
    trialEndsAt: w.trial_ends_at,
    periodEnd: w.period_end,
    anchor: w.billing_anchor ?? null, // before 017_stripe.sql, months follow the calendar
  };
  cache.set(workspaceId, { at: Date.now(), e });
  return e;
}

/** Forget a workspace's cached plan, after a change. */
export const forgetEntitlement = (workspaceId: string) => cache.delete(workspaceId);

const resetText = (m: Metric, anchor: string | null) => {
  if (METRICS[m].period === "day") return "They reset tomorrow";
  const d = new Date();
  const next = anchor ? cycleEnd(new Date(anchor), d) : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  return `They reset on ${next.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`;
};

/** A friendly "limit reached" answer, with the plan to boost to. */
function limitReached(e: Entitlement, m: Metric, limit: number) {
  const label = METRICS[m].label;
  if (m === "tasks") {
    const error = `You've used this month's ${limit.toLocaleString("en-US")} tasks on ${e.limits.name}${e.credits ? ` and your ${e.credits.toLocaleString("en-US")} pack tasks don't cover this` : ""}. Buy a task pack to keep going, or ${resetText(m, e.anchor).toLowerCase()}.`;
    return Response.json({ error, limit: true, metric: m, packs: true, boost: nextPlan(e.plan) }, { status: 429 });
  }
  // Not on this plan at all: name the plan it starts on.
  if (limit <= 0) {
    const on = firstWith(m);
    const error = `Your plan doesn't include ${label}. It starts on ${on ? PLANS[on].name : "a bigger plan"}.`;
    return Response.json({ error, limit: true, metric: m, boost: on }, { status: 429 });
  }
  const up = nextPlan(e.plan);
  const error = `You've used ${METRICS[m].period === "day" ? "today's" : "this month's"} ${limit} ${label} on ${e.limits.name}. ${resetText(m, e.anchor)}${up ? `, or boost to ${PLANS[up].name} now` : ""}.`;
  return Response.json({ error, limit: true, metric: m, boost: up }, { status: 429 });
}

/** Starter opens one toolset. A tool from the other one answers with the way up to Pro. */
export async function requireTrack(workspaceId: string, track: Track): Promise<Response | null> {
  const e = await entitlement(workspaceId);
  if (e.open[track]) return null;
  // A v5 Starter gets both toolsets on today's Starter; a one-toolset v7 or v8 plan gets both by choosing a plan on Billing.
  return Response.json({ error: `Your ${e.limits.name} plan has ${TRACKS[e.open.seo ? "seo" : "visibility"].label}. Add ${TRACKS[track].label} on the Billing page.`, limit: true, boost: null }, { status: 429 });
}

/** The Content plan starts on Starter. Free gets the research tools only. */
export async function requireContentPlan(workspaceId: string): Promise<Response | null> {
  const e = await entitlement(workspaceId);
  if (e.limits.plansPerMonth > 0) return null;
  return Response.json({ error: "The Content plan starts on Starter.", limit: true, boost: "foundation" }, { status: 429 });
}

/** The Agentic Writer and publishing: on every plan with articles (Free gets 1 to try), except a v5 Starter. */
export async function requireWriter(workspaceId: string): Promise<Response | null> {
  const e = await entitlement(workspaceId);
  if (e.limits.writer === "full" && e.open.seo) return null;
  return Response.json({ error: "The AI Writer starts on Starter.", limit: true, boost: "foundation" }, { status: 429 });
}

function readOnly(e: Entitlement) {
  const error =
    e.plan === "trial" ? "Your free trial has ended. Pick a plan to keep going. Your data is safe." : "This workspace is read-only until you pick a plan or billing is sorted out. Your data is safe.";
  return Response.json({ error, readOnly: true }, { status: 402 });
}

/** Stop changes when the trial ended or billing failed. Returns a Response to send back, or null to go on. */
export async function requireActive(workspaceId: string): Promise<Response | null> {
  const e = await entitlement(workspaceId);
  return e.readOnly ? readOnly(e) : null;
}

/** Whether n more tasks would be refused now, by the plan and its packs or by the brand's own limit. Takes nothing. */
export async function tasksShort(workspaceId: string, brandId: string, n: number): Promise<boolean> {
  const db = adminClient();
  if (!db || n <= 0) return false;
  const e = await entitlement(workspaceId);
  const period = periodOf("tasks", new Date(), e.anchor);
  const [all, brand, own] = await Promise.all([
    db.from("usage_counters").select("used").eq("workspace_id", workspaceId).eq("metric", "tasks").eq("period", period).maybeSingle(),
    db.from("brand_tasks").select("tasks").eq("brand_id", brandId).eq("period", period).maybeSingle(),
    db.from("brand_settings").select("task_limit").eq("brand_id", brandId).maybeSingle(),
  ]);
  const room = Math.max(0, METRICS.tasks.limit(e.limits) - Number(all.data?.used ?? 0)) + e.credits;
  const most = own.data?.task_limit as number | null | undefined;
  return n > room || (typeof most === "number" && Number(brand.data?.tasks ?? 0) + n > most);
}

export type Taken = { ok: true; giveBack: () => Promise<void>; used: number; limit: number; period: string; fromPack?: number } | { ok: false; response: Response };

/** Hand back once, however many times it's called: a route that does it itself and then fails is refunded by its meter too. */
const onlyOnce = (giveBack: () => Promise<void>) => {
  let done: Promise<void> | null = null;
  return () => (done ??= giveBack());
};

/**
 * Use n of a counted allowance. In a metered route it is handed back on its own when the route fails
 * or spends nothing. Elsewhere, call giveBack().
 * Fails open (allows) when counting is not set up, so a missing migration never blocks customers.
 * Tasks count on the brand whose work is running too (meter.ts), and stop at that brand's own limit when it has one.
 */
export async function take(workspaceId: string, metric: Metric, n = 1, opts: { refundIfFree?: boolean; brandId?: string | null } = {}): Promise<Taken> {
  const e = await entitlement(workspaceId);
  if (e.readOnly) return { ok: false, response: readOnly(e) };
  const limit = METRICS[metric].limit(e.limits);
  const period = periodOf(metric, new Date(), e.anchor);
  const db = adminClient();
  const noop = { ok: true as const, giveBack: async () => {}, used: 0, limit, period };
  if (!db) return noop;
  if (metric === "tasks") {
    const brandId = opts.brandId ?? (await meterBrand());
    if (brandId && !(await takeBrandTasks(db, brandId, workspaceId, period, n))) return { ok: false, response: await brandLimitReached(db, brandId) };
    const brandBack = async () => {
      if (brandId) await giveBackBrandTasks(db, brandId, period, n);
    };
    // The month's tasks first, then task packs.
    const { data, error } = await db.rpc("take_tasks", { p_ws: workspaceId, p_period: period, p_limit: limit, p_n: n });
    if (!error) {
      if (data === -1) {
        await brandBack();
        return { ok: false, response: limitReached(e, metric, limit) };
      }
      const fromPack = Number(data);
      const giveBack = onlyOnce(async () => {
        const { error } = await db.rpc("give_back_tasks", { p_ws: workspaceId, p_period: period, p_plan_n: n - fromPack, p_pack_n: fromPack });
        if (error) console.error(`Handing back ${n} tasks to ${workspaceId} failed:`, error.message);
        forgetEntitlement(workspaceId);
        await brandBack();
      });
      onRefund(giveBack, opts.refundIfFree ?? true);
      forgetEntitlement(workspaceId);
      return { ok: true, used: n, limit, giveBack, period, fromPack };
    }
    if (!/take_tasks/.test(error.message)) console.error("Task check failed:", error.message);
    // Before 022_tasks.sql: count tasks like any other allowance.
  }
  const { data, error } = await db.rpc("take_allowance", { p_ws: workspaceId, p_metric: metric, p_period: period, p_limit: limit, p_n: n });
  if (error) {
    if (!/take_allowance|usage_counters/.test(error.message)) console.error("Allowance check failed:", error.message);
    return noop;
  }
  if (data === -1) return { ok: false, response: limitReached(e, metric, limit) };
  const giveBack = onlyOnce(async () => {
    await db.rpc("give_back", { p_ws: workspaceId, p_metric: metric, p_period: period, p_n: n });
  });
  // Inside a metered route, a failed or free (saved) result hands the allowance back on its own.
  onRefund(giveBack, opts.refundIfFree ?? true);
  return { ok: true, used: Number(data), limit, giveBack, period };
}
