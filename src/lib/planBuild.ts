// Building the Content plan from keyword research: what a run is doing, when the next may start, and its rows as pieces.
// Pure, so tests can cover it. The server checks the same rules again (src/app/api/research/agentic/route.ts).

import type { BankRow, KeywordRun, NewCalendarItem } from "./db";
import { STAGES, type AgentResult } from "./research.ts";

/** Paid plans can refresh the Content plan once in this many days. */
export const REFRESH_DAYS = 30;
const DAY_MS = 864e5;
export type Refresh = { paid: boolean; onUpgrade: () => void };
export type PlanRow = Omit<BankRow, "id" | "added">;

/** What a plan goes through, in order. */
export const STEPS = [
  "Sitemap",
  "Current rankings",
  "Competitor keywords",
  "Pipeline generation keywords",
  "Solution awareness keywords",
  "Brand awareness keywords",
  "Existing articles",
  "Google results",
  "AI answers",
  "Page groups",
  "Clusters",
];
/** Where a run is in STEPS, from the words it saves as it goes. */
export const stepIndex = (step: string) => {
  const fixed = ["Reading the sitemap", "Checking what the site", "Finding competitors"].findIndex((x) => step.startsWith(x));
  if (fixed >= 0) return fixed;
  if (step.startsWith("Checking") && step.includes("existing articles")) return 6;
  if (step.startsWith("Reading Google")) return 7;
  if (step.startsWith("Reading AI")) return 8;
  if (step.startsWith("Grouping")) return 9;
  if (step.startsWith("Finding clusters")) return 10;
  const s = STAGES.findIndex((x) => step.includes(x.label));
  return s >= 0 ? s + 3 : 0;
};
const STALE = 20 * 60_000;
type RunTime = Pick<KeywordRun, "status" | "created_at">;
/** A plan run older than 20 minutes that never finished has stopped. */
export const isStale = (run: RunTime | null | undefined, now = Date.now()) => run?.status === "running" && now - new Date(run.created_at).getTime() > STALE;
/** A plan run that is still working. */
export const isRunning = (run: RunTime | null | undefined, now = Date.now()) => run?.status === "running" && !isStale(run, now);

/** A finished plan as Content Plan rows: new pages to write and existing pages to improve. Rows already approved are left out. */
export function planRows(res: AgentResult): PlanRow[] {
  const keywords = res.keywords ?? [];
  const approved = new Set(res.approved ?? []);
  const fresh = (res.groups ?? [])
    .filter((g) => !approved.has(g.primary))
    .map((g) => {
      const ks = keywords.filter((k) => k.group === g.id);
      const main = ks.find((k) => k.keyword === g.primary) ?? ks[0];
      const rival = ks.find((k) => k.competitor)?.competitor;
      return {
        keyword: g.primary,
        stage: g.stage,
        volume: g.volume,
        kd: main?.kd ?? null,
        intent: main?.intent ?? null,
        notes: null,
        source: rival ? `content plan: ${rival}` : "content plan",
        action: "new" as const,
        theme: g.theme,
        cpc: main?.cpc ?? null,
        url: null,
        rank: null,
        others: ks.filter((k) => k !== main).map((k) => k.keyword),
      };
    });
  const updates = (res.updates ?? [])
    .filter((u) => !approved.has(`update:${u.page}`))
    .map((u) => ({
      keyword: u.keyword,
      stage: u.stage,
      volume: u.volume,
      kd: u.kd,
      intent: u.intent,
      notes: null,
      source: "content plan: your sitemap",
      action: "update" as const,
      theme: u.theme,
      cpc: u.cpc,
      url: u.page,
      rank: u.rank ?? null,
      others: [],
    }));
  return [...fresh, ...updates];
}

/** A plan row as a Content Plan item. */
export const toItem = (siteId: string, r: PlanRow & { due_date?: string | null }): NewCalendarItem => ({
  site_id: siteId,
  keyword: r.keyword,
  secondary: r.others ?? [],
  stage: r.stage,
  theme: r.theme ?? null,
  volume: r.volume,
  difficulty: r.kd,
  intent: r.intent,
  cpc: r.cpc ?? null,
  source: r.source,
  notes: r.notes,
  due_date: r.due_date ?? null,
  action: r.action ?? "new",
  current_url: r.url ?? null,
  current_rank: r.rank ?? null,
});

/** What someone can do about the plan now: build the first one, refresh it, wait until a day, or get a plan with refreshes. */
export type Offer = { kind: "unknown" | "running" | "build" | "refresh" | "upgrade" } | { kind: "wait"; until: Date };

/** The first plan is free on every plan. After it, paid plans refresh once a month. `runs` are newest first, null until read. */
export function buildOffer(runs: RunTime[] | null, paid: boolean, now: number): Offer {
  if (!runs) return { kind: "unknown" };
  if (runs.some((r) => isRunning(r, now))) return { kind: "running" };
  const done = runs.find((r) => r.status === "done");
  if (!done) return { kind: "build" };
  if (!paid) return { kind: "upgrade" };
  const until = new Date(new Date(done.created_at).getTime() + REFRESH_DAYS * DAY_MS);
  return until.getTime() <= now ? { kind: "refresh" } : { kind: "wait", until };
}

/** The newest run when it ended without a plan, unless someone stopped it. */
export function failedRun<T extends RunTime & { error: string | null }>(runs: T[] | null, now: number): T | null {
  const last = runs?.[0];
  if (!last || last.error === STOPPED) return null;
  return last.status === "failed" || isStale(last, now) ? last : null;
}
/** The error the server saves on a run someone stopped. */
export const STOPPED = "Stopped.";

/** Two people can start a run at the same moment. The first one keeps it: this is the run that beat `mine`, or null. */
export function runAhead<T extends { id: string; created_at: string }>(mine: T, running: T[]): T | null {
  const before = (a: T, b: T) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || (a.id < b.id ? -1 : 1);
  const first = [...running].sort(before)[0];
  return first && first.id !== mine.id && before(first, mine) < 0 ? first : null;
}
