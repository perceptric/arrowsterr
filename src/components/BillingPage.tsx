"use client";

import { askConfirm } from "@/components/Dialogs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useState } from "react";
import { atLeast, getPlanUsage, type PlanUsage, type Workspace } from "@/lib/db";
import { LADDER, PLANS, TASK_COST, TASK_PACKS, TRACKS, type Interval, type PackId, type PlanId } from "@/lib/plans";
import { savedPlanPick, savePlanPick } from "@/lib/planPick";
import type { RunAuth } from "@/lib/runner";
import { IntervalSwitch, PlanGrid, type Choice } from "./PlanGrid";
import { LockedShowcase, showPlans } from "./Locked";
import { post } from "./research/shared";
import { BrandUsage } from "./BrandUsage";
import { EnginePicks } from "./EnginePicks";
import { Button, buttonClass, ErrorNote, Meter } from "./ui";
import { errorText } from "@/lib/errors";

export const SALES = "mailto:sales@arrowsterr.com?subject=Arrowsterr%20Enterprise";
const date = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const rank = (id: PlanId) => LADDER.indexOf(id);

/**
 * Pick a plan: Checkout for a first plan, an instant switch after that. Returns a message, or opens Stripe.
 * Without extra tasks or extra prompts, the workspace keeps the ones it has.
 */
export async function choosePlan(auth: RunAuth, plan: PlanId, interval: Interval, choice: { tasks?: number; prompts?: number } = {}) {
  const r = await post<{ url?: string; changed?: boolean }>(auth, "/api/billing/checkout", { plan, interval, ...choice });
  if (r.url) window.location.href = r.url;
  return r.changed ? `You're on ${PLANS[plan].name} now.` : "";
}

/** Buy a task pack: opens Stripe Checkout. */
export async function buyPack(auth: RunAuth, pack: PackId) {
  const r = await post<{ url: string }>(auth, "/api/billing/pack", { pack });
  window.location.href = r.url;
}

/** Plan, allowances, and every plan to pick from. */
export function BillingPage({ sb, ws, auth, onPlan }: { sb: SupabaseClient; ws: Workspace; auth: RunAuth; onPlan: () => void }) {
  const isAdmin = atLeast(ws.role, "admin");
  const [plan, setPlan] = useState<PlanUsage | null>(null);
  // The plan picked on a pricing card before signing up. It only counts until they pay.
  const [picked] = useState(savedPlanPick);
  const [cycle, setCycle] = useState<Interval>(picked?.interval ?? "month");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const p = await getPlanUsage(sb, ws.id).catch((e) => (setError(errorText(e)), null));
    setPlan(p);
    if (p?.interval) setCycle(p.interval);
    return p;
  }, [sb, ws.id]);

  useEffect(() => {
    load();
    // Back from Stripe Checkout: the webhook lands within seconds, so look again a few times.
    const params = new URLSearchParams(window.location.search);
    if (params.get("pack") === "done") {
      params.delete("pack");
      window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
      const before = Date.now();
      const t = window.setInterval(async () => {
        await load();
        if (Date.now() - before > 12_000) window.clearInterval(t);
      }, 2000);
      setNotice("Thanks! Your tasks are added as soon as Stripe confirms the payment.");
      return () => window.clearInterval(t);
    }
    if (params.get("checkout") !== "done") return;
    params.delete("checkout");
    window.history.replaceState(null, "", window.location.pathname + (params.size ? `?${params}` : ""));
    let tries = 0;
    const timer = window.setInterval(async () => {
      const p = await load();
      if ((p && p.plan !== "trial" && p.plan !== "legacy" && p.status === "active") || ++tries >= 10) {
        window.clearInterval(timer);
        if (p) setNotice(`You're on ${p.name} now.`);
        onPlan();
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [load, onPlan]);

  // "See Pro" elsewhere in the app links to the plan cards, which sit below the usage.
  const ready = Boolean(plan);
  useEffect(() => {
    if (ready && window.location.hash === "#plans") showPlans();
  }, [ready]);

  async function act(key: string, fn: () => Promise<string | void>) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const done = await fn();
      if (done) {
        setNotice(done);
        await load();
        onPlan();
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  const paying = Boolean(plan && plan.customer && plan.plan !== "trial" && plan.plan !== "legacy" && plan.status !== "read_only");
  useEffect(() => {
    if (paying) savePlanPick(null);
  }, [paying]);
  const start = paying ? null : picked;
  const portal = () =>
    act("portal", async () => {
      const r = await post<{ url: string }>(auth, "/api/billing/portal", {});
      window.location.href = r.url;
    });
  // What the current plan has, so its card starts there.
  const current = paying && plan ? { plan: plan.plan, tasks: plan.taskSteps, prompts: plan.promptSteps } : null;
  const button = (id: PlanId, choice: Choice | null) => {
    if (id === "enterprise" || !choice)
      return (
        <a href={SALES} className={buttonClass("secondary", "md", true)}>
          Talk to us
        </a>
      );
    const samePick = current?.plan === id && current.tasks === choice.tasks && current.prompts === choice.prompts && !plan?.older;
    const same = samePick && (plan?.interval ?? "month") === cycle;
    if (same)
      return (
        <Button variant="secondary" block disabled>
          Current plan
        </Button>
      );
    const up = !paying || !plan || rank(id) > rank(plan.plan);
    const label = !paying ? "Choose" : samePick ? `Switch to ${cycle === "year" ? "yearly" : "monthly"}` : plan?.plan === id ? "Update plan" : up ? "Boost" : "Switch";
    const key = `${id}-${choice.tasks}-${choice.prompts}`;
    return (
      <button
        type="button"
        className={`aw-btn aw-btn--block ${up || !paying ? "aw-btn--primary" : "aw-btn--secondary"}`}
        disabled={!isAdmin || busy !== null}
        title={isAdmin ? undefined : "Ask an admin"}
        onClick={async () => {
          if (paying && !(await askConfirm({ title: plan?.plan === id ? `Update your ${PLANS[id].name} plan?` : `Switch to ${PLANS[id].name}?`, text: plan?.firstCharge ? `You won't be charged until ${date(plan.firstCharge)}.` : "The difference is charged or credited today.", action: plan?.plan === id ? "Update plan" : "Switch plan", danger: false, about: { icon: "card", kind: "Plan", name: PLANS[id].name } }))) return;
          act(key, () => choosePlan(auth, id, cycle, choice));
        }}
      >
        {busy === key ? "Opening..." : label}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-lead text-muted">Your plan, tasks and invoices.</p>
        {plan?.customer && isAdmin ? (
          <Button
            variant="secondary"
            disabled={busy !== null}
            onClick={portal}
          >
            {busy === "portal" ? "Opening..." : "Invoices & payment"}
          </Button>
        ) : null}
      </div>
      {error ? <ErrorNote error={error} onRetry={plan ? undefined : () => (setError(""), void load())} /> : null}
      {notice ? <p className="aw-callout text-read">{notice}</p> : null}

      {plan ? (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="aw-h4 mb-0">{plan.name}</h2>
            {plan.lifetime ? (
              <span className="aw-tag aw-tag--muted">Paid once</span>
            ) : plan.status === "read_only" ? (
              <span className="aw-tag aw-tag--neg">Read-only</span>
            ) : plan.status === "past_due" ? (
              <span className="aw-tag aw-tag--warn">Payment failed</span>
            ) : plan.trialLeft !== null ? (
              <span className="aw-tag aw-tag--muted">{plan.trialLeft} days left</span>
            ) : null}
            {plan.cancelAt ? <span className="aw-small">Ends {date(plan.cancelAt)}</span> : paying && plan.firstCharge ? <span className="aw-small">First payment {date(plan.firstCharge)}</span> : plan.periodEnd && paying ? <span className="aw-small">Renews {date(plan.periodEnd)}</span> : plan.lifetime ? <span className="aw-small">Tasks reset {date(plan.resetsAt)}</span> : null}
          </div>
          {paying && plan.older ? (
            <p className="text-lead text-muted">
              You&apos;re on an earlier price, and you keep it for as long as you stay on this plan. {plan.track ? <>It opens <strong>{TRACKS[plan.track].label}</strong> only. </> : null}Choosing a plan below moves you to today&apos;s price{plan.track ? " and opens everything" : ""}.
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-3">
            {plan.allowances
              .filter((a) => a.metric === "tasks")
              .map((a) => (
                <Meter key={a.metric} label="Tasks this month" used={a.used} limit={a.limit} />
              ))}
            <div className="aw-card-stat">
              <span className="aw-small">Task packs</span>
              <span className="aw-num">{plan.credits.toLocaleString("en-US")}</span>
              <span className="text-note text-muted">Used after the month&apos;s tasks. Never expire.</span>
            </div>
            {plan.allowances
              .filter((a) => a.metric === "checknow" && a.limit > 0)
              .map((a) => (
                <Meter key={a.metric} label="On-demand checks today" used={a.used} limit={a.limit} />
              ))}
          </div>
        </section>
      ) : null}

      {plan?.lifetime && plan.limits.enginePicks ? (
        <EnginePicks key={plan.limits.engines?.join()} picks={plan.limits.enginePicks} value={plan.limits.engines ?? []} canEdit={isAdmin && busy === null} saving={busy === "engines"} onSave={(engines) => act("engines", async () => (await post(auth, "/api/billing/engines", { engines }), "Saved. Your next weekly check uses these."))} />
      ) : null}

      <BrandUsage auth={auth} isAdmin={isAdmin} />

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="aw-h4 mb-0">Task packs</h2>
          <p className="text-lead text-muted">Ran out of tasks? Top up any time. Pack tasks never expire. Tracking your AI Visibility prompts never uses tasks.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {TASK_PACKS.map((p) => (
            <div key={p.id} className="aw-frame flex flex-col gap-3 p-5">
              <span className="aw-num text-title font-semibold text-ink">{p.tasks.toLocaleString("en-US")} tasks</span>
              <span className="text-lead text-muted">
                ${p.price} · ${((p.price / p.tasks) * 1000).toFixed(2)} per 1,000
              </span>
              <Button size="sm" className="self-start" disabled={!isAdmin || busy !== null} title={isAdmin ? undefined : "Ask an admin"} onClick={() => act(p.id, () => buyPack(auth, p.id))}>
                {busy === p.id ? "Opening..." : "Buy"}
              </Button>
            </div>
          ))}
        </div>
        <details className="aw-frame px-5 py-3 text-lead">
          <summary className="cursor-pointer font-medium text-ink">Task costs</summary>
          <ul className="mt-3 grid gap-1.5 sm:grid-cols-2 text-muted">
            {[
              ["Keyword lookup", TASK_COST.keyword],
              ["Domain research", TASK_COST.domain],
              ["Competitive analysis", TASK_COST.gap],
              ["Your pages on Google", TASK_COST.pages],
              ["Content brief", TASK_COST.brief],
              ["Writer agent job", TASK_COST.agent],
              ["Stats with sources", TASK_COST.stats],
              ["Interactive element", TASK_COST.widget],
              ["Small AI job", TASK_COST.ai],
              ["Shopping prompt, each day", 1],
              ["Shopping deep check", TASK_COST.shopDeep],
            ].map(([k, v]) => (
              <li key={k as string} className="flex justify-between gap-3 border-b border-rule-faint py-1">
                <span>{k}</span>
                <span className="aw-num text-ink">{v} {v === 1 ? "task" : "tasks"}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-ui text-muted">Tracking AI Visibility prompts and publishing use no tasks.</p>
        </details>
      </section>

      {plan ? <LockedShowcase plan={plan} /> : null}

      {plan?.lifetime ? (
        <section id="plans" className="flex scroll-mt-16 flex-col items-start gap-3">
          <h2 className="aw-h4 mb-0">Lifetime tier</h2>
          <p className="text-lead text-muted">You bought this plan on AppSumo, so that&apos;s where you change its tier or ask for a refund. A new tier shows up here within a few minutes, and your work stays as it is.</p>
          <a href="https://appsumo.com/account/products/" target="_blank" rel="noreferrer" className={buttonClass("secondary")}>
            Open AppSumo
          </a>
        </section>
      ) : (
        <section id="plans" className="flex scroll-mt-16 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="aw-h4 mb-0">Plans</h2>
            <IntervalSwitch value={cycle} onChange={setCycle} />
          </div>
          {plan && start ? <p className="text-lead text-muted">You picked {PLANS[start.plan].name} before you signed up, so its card is ready for you.</p> : null}
          {plan?.firstCharge && !plan.cancelAt ? <p className="text-lead text-muted">You won&apos;t be charged until {date(plan.firstCharge)}.</p> : null}
          {plan ? <PlanGrid key={current ? `${current.plan}-${current.tasks}-${current.prompts}` : "new"} interval={cycle} current={current} start={start} action={button} /> : null}
        </section>
      )}
    </div>
  );
}
