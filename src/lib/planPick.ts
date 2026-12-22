// The plan someone picked on a pricing card before they had an account. The website and /pricing open
// /signup?plan=scale&mix=both&interval=year&prompts=0&tasks=2. The app keeps the pick in this browser through the
// confirm email, onboarding and the trial, and Billing starts that plan's card on it.
// The parsing is pure, so tests/planPick.test.ts runs it without a browser.
import { MIXES, PROMPT_STEP, SELF_SERVE, TASK_STEP, type Interval, type Mix, type PlanId } from "./plans.ts";

export type PlanPick = { plan: PlanId; interval: Interval; mix: Mix; tasks: number; prompts: number };

const KEYS = ["plan", "mix", "interval", "prompts", "tasks"];
const STORE = "arrowsterr.planPick";

const steps = (v: string | null, max: number) => {
  const n = Number(v ?? 0);
  return Number.isInteger(n) && n > 0 ? Math.min(n, max) : 0;
};

/** The pick in an address's query, or null when it names no plan people can buy themselves. */
export function readPlanPick(search: string): PlanPick | null {
  const q = new URLSearchParams(search);
  const plan = SELF_SERVE.find((id) => id === q.get("plan"));
  if (!plan) return null;
  const mix = MIXES.find((m) => m === q.get("mix")) ?? "both";
  return {
    plan,
    interval: q.get("interval") === "year" ? "year" : "month",
    mix,
    tasks: steps(q.get("tasks"), TASK_STEP.max),
    // SEO Research only tracks no prompts, so it never carries prompt steps.
    prompts: mix === "seo" ? 0 : steps(q.get("prompts"), PROMPT_STEP.max),
  };
}

/** The Create account address for a pick. */
export function signupHref(p: PlanPick): string {
  return `/signup?${new URLSearchParams({ plan: p.plan, mix: p.mix, interval: p.interval, prompts: String(p.prompts), tasks: String(p.tasks) })}`;
}

/** The query without the pick. Starts with "?" when anything is left. */
export function withoutPlanPick(search: string): string {
  const q = new URLSearchParams(search);
  for (const k of KEYS) q.delete(k);
  const s = q.toString();
  return s ? `?${s}` : "";
}

/** Keep the pick in this browser, or forget it with null. */
export function savePlanPick(p: PlanPick | null) {
  try {
    if (p) localStorage.setItem(STORE, signupHref(p).split("?")[1]);
    else localStorage.removeItem(STORE);
  } catch {
    // Storage blocked: Billing starts on the plain cards.
  }
}

/** The pick kept in this browser. */
export function savedPlanPick(): PlanPick | null {
  try {
    return readPlanPick(localStorage.getItem(STORE) ?? "");
  } catch {
    return null;
  }
}
