// Every plan's price, limits and features, in one place. Billing, allowance checks, the daily job
// and the pricing page all read from here, so changing a plan is a change to this file only.
// Shared by the server and the browser.

export type LifetimeId = "lifetime1" | "lifetime2" | "lifetime3" | "lifetime4" | "lifetime5" | "lifetime6";
export type PlanId = "free" | "trial" | "foundation" | "scale" | "thrive" | "agency" | "enterprise" | "legacy" | LifetimeId;
export type Reports = "basic" | "templates" | "share" | "whitelabel";

export type Plan = {
  id: PlanId;
  name: string;
  tagline: string;
  price: number; // US dollars a month, billed monthly
  annual: number; // US dollars a month, billed yearly
  prompts: number; // shared by every brand in the workspace
  brands: number;
  seats: number;
  competitors: number; // per brand
  historyDays: number;
  checkEvery: number; // every AI is checked every N days: 7 is weekly, 1 is daily
  checkNowPerDay: number; // prompts a day that can be re-checked on demand
  engines: string[] | null; // the AIs this plan checks; null is every one
  enginePicks: number; // how many AIs the workspace picks itself (Extras.engines); 0: the plan's own list
  briefsPerMonth: number;
  plansPerMonth: number; // 0: no Content Plan or content briefs
  planMaxKeywords: 30 | 60 | 120;
  researchPerMonth: number; // Keyword & Website Research: keyword and website lookups
  tasksPerMonth: number; // every action someone clicks costs tasks; tracking never does
  aiPerMonth: number; // fair use ceiling for writer messages, ideas, AI summaries, new brands and the report agent
  pageviewsPerMonth: number; // visits recorded by the tracking script, across all brands
  writer: "none" | "full";
  draftsPerBrand: number; // Agentic Writer drafts each brand may start a month (pricing v5 and the trial); Regenerate is free
  articlesPerMonth: number; // Agentic Writer drafts the whole workspace may start a month (pricing v6); 0 counts per brand instead
  articlesOnce: boolean; // articlesPerMonth is a one-time allowance, never reset (Free: 1 article to try)
  articleTasks: number; // pricing v8 to v10: tasks one Agentic Writer article takes instead of counting articles (0: counted by articlesPerMonth or draftsPerBrand)
  mcp: boolean; // the MCP server and the 60+ skills; each call uses tasks (TASK_COST.mcp)
  reports: Reports;
  alerts: boolean; // Slack, Zapier and the API
  sso: boolean;
  partner: boolean; // the partner API and brand keys (Extras.partner, set by us by hand); no brand cap
};

export const UNLIMITED = 1000;
/** A partner workspace's brand cap: one brand per customer, so in practice none. Fits the database's int. */
export const PARTNER_BRANDS = 1_000_000;
const base = { sso: false, engines: null, enginePicks: 0, briefsPerMonth: 0, planMaxKeywords: 120, researchPerMonth: 0, aiPerMonth: 0, draftsPerBrand: 0, articlesPerMonth: 0, articlesOnce: false, articleTasks: 0, partner: false } as const;
/** Drafts a brand may start each month on plans with the Agentic Writer (docs/content-v2.md: 10 articles a month). */
export const DRAFTS_PER_BRAND = 10;

/** Pricing v8 to v10: one Agentic Writer article takes this many tasks (research, outline and writing), instead of a monthly article count. */
export const ARTICLE_TASKS = 200;
/** Add visuals on an article on its own (visuals/server.ts). A run that Write draft starts costs nothing extra. */
const VISUALS_TASKS = 30;

/**
 * Lifetime plans, sold once on AppSumo (docs/appsumo.md). Hidden: they're on no pricing page or checkout. `price` is paid once.
 * Tasks still reset every month. Prompts are checked weekly, on ChatGPT for tier 1 and on 3 picked AIs above it.
 */
const lifetime = (tier: 1 | 2 | 3 | 4 | 5 | 6, p: Pick<Plan, "price" | "brands" | "seats" | "prompts" | "tasksPerMonth" | "pageviewsPerMonth">): Plan => ({
  ...base,
  ...p,
  id: `lifetime${tier}`,
  name: `Lifetime Tier ${tier}`,
  tagline: "",
  annual: p.price,
  competitors: 10,
  historyDays: 365,
  checkEvery: 7,
  checkNowPerDay: 0,
  engines: tier === 1 ? ["ChatGPT"] : ["ChatGPT", "Gemini", "AI Overview"],
  enginePicks: tier === 1 ? 0 : 3,
  plansPerMonth: 1,
  writer: "full",
  articleTasks: ARTICLE_TASKS,
  mcp: true,
  reports: "whitelabel",
  alerts: false,
});

// Pricing v10 (docs/pricing-v10.md). Plans sold by usage: 1x, 3x and 5x, where 1x is 2,000 tasks (PLAN_USAGE).
// Prices are US dollars a month.
export const PLANS: Record<PlanId, Plan> = {
  // No longer sold (pricing v7 has no Free plan). Workspaces already on it keep it.
  free: { ...base, id: "free", name: "Free", tagline: "Free forever. See where AI names you.", price: 0, annual: 0, prompts: 15, brands: 1, seats: 1, competitors: 3, historyDays: 30, checkEvery: 7, checkNowPerDay: 0, engines: ["ChatGPT", "AI Overview"], plansPerMonth: 0, planMaxKeywords: 30, tasksPerMonth: 200, pageviewsPerMonth: 10_000, writer: "full", articlesPerMonth: 1, articlesOnce: true, mcp: false, reports: "basic", alerts: false },
  foundation: { ...base, id: "foundation", name: "Starter", tagline: "For one business that wants more customers", price: 39, annual: 33, prompts: 25, brands: 1, seats: 1, competitors: 10, historyDays: 180, checkEvery: 1, checkNowPerDay: 3, plansPerMonth: 1, tasksPerMonth: 2_000, pageviewsPerMonth: 25_000, writer: "full", articleTasks: ARTICLE_TASKS, mcp: true, reports: "templates", alerts: false },
  scale: { ...base, id: "scale", name: "Pro", tagline: "More room for a growing team", price: 59, annual: 50, prompts: 50, brands: 3, seats: 3, competitors: 15, historyDays: 365, checkEvery: 1, checkNowPerDay: 10, plansPerMonth: 1, tasksPerMonth: 6_000, pageviewsPerMonth: 250_000, writer: "full", articleTasks: ARTICLE_TASKS, mcp: true, reports: "templates", alerts: true },
  agency: { ...base, id: "agency", name: "Agency", tagline: "Every client, your brand on the report", price: 99, annual: 84, prompts: 75, brands: 10, seats: 5, competitors: 25, historyDays: 730, checkEvery: 1, checkNowPerDay: 15, plansPerMonth: 1, tasksPerMonth: 10_000, pageviewsPerMonth: 2_000_000, writer: "full", articleTasks: ARTICLE_TASKS, mcp: true, reports: "whitelabel", alerts: true },
  enterprise: { ...base, id: "enterprise", name: "Enterprise", tagline: "Custom volume, security and support", price: 1500, annual: 1500, prompts: 1500, brands: UNLIMITED, seats: UNLIMITED, competitors: 50, historyDays: 1095, checkEvery: 1, checkNowPerDay: 500, plansPerMonth: 1, tasksPerMonth: 50_000, pageviewsPerMonth: 10_000_000, writer: "full", articlesPerMonth: 150, mcp: true, reports: "whitelabel", alerts: true, sso: true },
  // No longer sold. Workspaces that bought it keep it.
  thrive: { ...base, id: "thrive", name: "Thrive", tagline: "", price: 149, annual: 127, prompts: 50, brands: UNLIMITED, seats: 5, competitors: 15, historyDays: 365, checkEvery: 1, checkNowPerDay: 10, plansPerMonth: 1, tasksPerMonth: 20_000, pageviewsPerMonth: 500_000, writer: "full", draftsPerBrand: DRAFTS_PER_BRAND, mcp: true, reports: "templates", alerts: true },
  // 7 days of Pro with fewer prompts. No card. Then the workspace goes read-only until it picks a plan, and keeps its data.
  trial: { ...base, id: "trial", name: "Trial", tagline: "", price: 0, annual: 0, prompts: 25, brands: 3, seats: 3, competitors: 10, historyDays: 180, checkEvery: 1, checkNowPerDay: 5, plansPerMonth: 1, tasksPerMonth: 500, pageviewsPerMonth: 25_000, writer: "full", draftsPerBrand: 3, mcp: true, reports: "templates", alerts: false },
  // Sold on AppSumo only.
  lifetime1: lifetime(1, { price: 59, brands: 1, seats: 1, prompts: 10, tasksPerMonth: 400, pageviewsPerMonth: 25_000 }),
  lifetime2: lifetime(2, { price: 149, brands: 2, seats: 3, prompts: 25, tasksPerMonth: 1_000, pageviewsPerMonth: 50_000 }),
  lifetime3: lifetime(3, { price: 299, brands: 5, seats: 6, prompts: 60, tasksPerMonth: 2_000, pageviewsPerMonth: 100_000 }),
  lifetime4: lifetime(4, { price: 549, brands: 10, seats: 10, prompts: 120, tasksPerMonth: 4_000, pageviewsPerMonth: 250_000 }),
  lifetime5: lifetime(5, { price: 859, brands: 15, seats: 20, prompts: 240, tasksPerMonth: 6_000, pageviewsPerMonth: 500_000 }),
  lifetime6: lifetime(6, { price: 1349, brands: 25, seats: 30, prompts: 400, tasksPerMonth: 8_000, pageviewsPerMonth: 1_000_000 }),
  // Workspaces made before billing existed keep what they had until they pick a plan.
  legacy: { ...base, id: "legacy", name: "Early access", tagline: "", price: 0, annual: 0, prompts: 50, brands: UNLIMITED, seats: 15, competitors: 25, historyDays: 365, checkEvery: 1, checkNowPerDay: 50, plansPerMonth: 1, tasksPerMonth: 30_000, pageviewsPerMonth: 500_000, writer: "full", draftsPerBrand: DRAFTS_PER_BRAND, mcp: true, reports: "whitelabel", alerts: true },
};

/** Pricing v9 limits. Workspaces whose Stripe price is v9 keep them (Extras.limitsFrom "v9"). */
const V9 = {
  foundation: { ...PLANS.foundation, price: 39, annual: 33, prompts: 25, brands: 2, seats: 2, tasksPerMonth: 2_500 },
  scale: { ...PLANS.scale, price: 89, annual: 76, prompts: 75, brands: 5, seats: 5, tasksPerMonth: 6_000 },
  agency: { ...PLANS.agency, price: 249, annual: 212, prompts: 200, brands: 25, seats: 15, checkNowPerDay: 30, tasksPerMonth: 12_000 },
};
export const PLANS_V9: Partial<Record<PlanId, Plan>> = V9;

/** Pricing v8 limits. Workspaces whose Stripe price is v8 keep them (Extras.limitsFrom "v8"), with their one-toolset pick if they made one. */
export const PLANS_V8: Partial<Record<PlanId, Plan>> = {
  foundation: { ...V9.foundation, price: 29, annual: 25, tasksPerMonth: 1_200 },
  scale: { ...V9.scale, tasksPerMonth: 4_000 },
  agency: V9.agency,
};

/** Pricing v6 and v7 limits. Workspaces whose Stripe price is v6 or v7 keep them (Extras.limitsFrom "v7"). */
export const PLANS_V7: Partial<Record<PlanId, Plan>> = {
  foundation: { ...base, id: "foundation", name: "Starter", tagline: "For one marketer", price: 49, annual: 42, prompts: 50, brands: 2, seats: 3, competitors: 10, historyDays: 180, checkEvery: 1, checkNowPerDay: 3, plansPerMonth: 1, tasksPerMonth: 2_000, pageviewsPerMonth: 25_000, writer: "full", articlesPerMonth: 3, mcp: true, reports: "templates", alerts: false },
  scale: { ...base, id: "scale", name: "Pro", tagline: "More prompts, tasks and articles for a growing team", price: 199, annual: 169, prompts: 150, brands: 5, seats: 5, competitors: 15, historyDays: 365, checkEvery: 1, checkNowPerDay: 10, plansPerMonth: 1, tasksPerMonth: 8_000, pageviewsPerMonth: 250_000, writer: "full", articlesPerMonth: 20, mcp: true, reports: "templates", alerts: true },
  agency: { ...base, id: "agency", name: "Agency", tagline: "Every client, your brand on the report", price: 599, annual: 509, prompts: 500, brands: 25, seats: 15, competitors: 25, historyDays: 730, checkEvery: 1, checkNowPerDay: 30, plansPerMonth: 1, tasksPerMonth: 20_000, pageviewsPerMonth: 2_000_000, writer: "full", articlesPerMonth: 60, mcp: true, reports: "whitelabel", alerts: true },
};

/**
 * Pricing v5 limits. Workspaces whose Stripe price is v5 or older keep them (Extras.limitsFrom), with
 * Starter's one-toolset split (STARTER) and drafts counted per brand.
 */
export const PLANS_V5: Partial<Record<PlanId, Plan>> = {
  foundation: { ...base, id: "foundation", name: "Starter", tagline: "One toolset: AI Visibility or Organic Research", price: 39, annual: 33, prompts: 50, brands: 3, seats: 2, competitors: 10, historyDays: 180, checkEvery: 1, checkNowPerDay: 3, plansPerMonth: 1, tasksPerMonth: 3_000, pageviewsPerMonth: 25_000, writer: "none", mcp: false, reports: "templates", alerts: false },
  scale: { ...base, id: "scale", name: "Pro", tagline: "Both toolsets, with the AI Writer", price: 179, annual: 152, prompts: 150, brands: 10, seats: 5, competitors: 15, historyDays: 365, checkEvery: 1, checkNowPerDay: 10, plansPerMonth: 1, tasksPerMonth: 8_000, pageviewsPerMonth: 250_000, writer: "full", draftsPerBrand: DRAFTS_PER_BRAND, mcp: true, reports: "templates", alerts: true },
  agency: { ...base, id: "agency", name: "Agency", tagline: "Every client, your brand on the report", price: 499, annual: 424, prompts: 400, brands: UNLIMITED, seats: 15, competitors: 25, historyDays: 730, checkEvery: 1, checkNowPerDay: 30, plansPerMonth: 1, tasksPerMonth: 20_000, pageviewsPerMonth: 2_000_000, writer: "full", draftsPerBrand: DRAFTS_PER_BRAND, mcp: true, reports: "whitelabel", alerts: true },
};

/** No monthly article cap on v8 to v10 plans: each article pays in tasks instead. Fits writer_take_draft's int limit. */
const ARTICLE_ROOM = 100_000;

/**
 * How the Agentic Writer counts drafts for these limits: in tasks (v8 to v10), per workspace (v6 and v7), once ever (Free),
 * or per brand (v5 and the trial). `period` is the billing month from periodOf("tasks").
 */
export function draftQuota(l: Plan, period: string): { limit: number; period: string; scope: "brand" | "workspace"; tasks?: number } {
  if (l.articleTasks > 0) return { limit: l.writer === "full" ? ARTICLE_ROOM : 0, period, scope: "workspace", tasks: l.articleTasks };
  if (l.articlesPerMonth > 0) return { limit: l.articlesPerMonth, period: l.articlesOnce ? "once" : period, scope: "workspace" };
  return { limit: l.draftsPerBrand, period, scope: "brand" };
}

/**
 * What each plan may do with reports (docs/reports.md, section 19). Limits stop new reports and links only;
 * reports and links made before a downgrade keep working.
 */
export type ReportLimits = { saved: number; live: boolean; secure: boolean; whiteLabel: boolean; schedules: number };
export function reportLimits(plan: PlanId): ReportLimits {
  switch (plan) {
    case "free":
      return { saved: 1, live: false, secure: false, whiteLabel: false, schedules: 0 };
    case "foundation":
    case "trial":
      return { saved: 10, live: true, secure: false, whiteLabel: false, schedules: 2 };
    case "scale":
    case "thrive":
      return { saved: 50, live: true, secure: true, whiteLabel: false, schedules: 10 };
    default:
      return { saved: UNLIMITED, live: true, secure: true, whiteLabel: PLANS[plan]?.reports === "whitelabel", schedules: UNLIMITED };
  }
}

/** What each action costs in tasks. About half a cent of our cost per task. Tracking AI Visibility prompts is never counted; shopping prompts are. */
export const TASK_COST = {
  keyword: 10, // one keyword overview, or one list of ideas
  bulk: (n: number) => Math.max(5, Math.ceil(n / 10)), // enriching many keywords at once
  domain: 10, // a website's keywords, pages and competitors; also the domain_overview MCP tool (size, 12 months, top 100 keywords)
  gap: 25, // a competitive analysis
  backlinks: 10, // who links to a site or page: totals, 12 months, top referring domains, links and anchors
  pages: 40, // every page of your site on Google
  brief: 100, // a full content brief
  serp: 20, // Google's top 10 for one keyword, every page read
  agent: 15, // a writer agent job: a section, a table or links
  stats: 30, // a writer agent job that searches the web for stats
  widget: 25, // an interactive element
  ai: 3, // a small AI job: ideas, a summary, prompt suggestions
  mcp: 1, // one MCP tool call or skill step that reads or changes the workspace; keyword_research uses keyword, domain_overview uses domain
  guideline: 10, // reading a site for its brand guideline
  article: ARTICLE_TASKS, // pricing v8: one Agentic Writer article
  refresh: 100, // a refresh of a live page from its Search Console searches (Analytics, pageRefreshServer.ts)
  product: 5, // one product or collection fix, ready to approve
  visuals: VISUALS_TASKS, // Add visuals on an article
  shop: (prompts: number, sample: number) => (sample === 1 ? Math.ceil(prompts / 2) : Math.floor(prompts / 2)), // one of AI Shopping's two daily samples: a prompt's 4 runs a day come to 1 task
  shopDeep: 5, // a deep check: 20 runs of one shopping prompt
} as const;

/**
 * The two toolsets. Every plan sold today opens both. A v7 or v8 subscriber who ticked one keeps just that one
 * (Extras.track), and so does a Starter subscriber on v5 prices.
 */
export type Track = "visibility" | "seo";
export const TRACKS: Record<Track, { label: string; short: string; text: string }> = {
  visibility: { label: "AI Search", short: "AI Search", text: "Prompts checked daily across AI, competitors and reports" },
  seo: { label: "SEO Research", short: "SEO Research", text: "Keyword, domain and competitive research, the Content plan and the AI Writer" },
};
/** What a v7 or v8 Stripe price opens: both toolsets, or the one its subscriber ticked. */
export type Mix = "both" | Track;

/** Tasks a month on a v8 or v7 AI Search-only plan: enough for Zippie, MCP and reports, none for research. */
export const VIS_TASKS_V8: Partial<Record<PlanId, number>> = { foundation: 300, scale: 1_000, agency: 3_000 };
export const VIS_TASKS_V7: Partial<Record<PlanId, number>> = { foundation: 500, scale: 1_500, agency: 4_000 };

/** A plan's price for a billing period, US dollars a month. */
export const priceOf = (plan: PlanId, interval: Interval): number => (interval === "year" ? PLANS[plan].annual : PLANS[plan].price);

/** How many times the base usage each plan has. 1x is USAGE_TASKS a month. */
export const PLAN_USAGE: Partial<Record<PlanId, number>> = { foundation: 1, scale: 3, agency: 5 };
export const USAGE_TASKS = 2_000;
/** The most articles these tasks can write, if they all go to writing. */
export const articlesIn = (tasks: number): number => Math.floor(tasks / ARTICLE_TASKS);

/** Extra tasks a month, sold in steps on top of a paid plan (Extras.tasks). Yearly is 15% off. */
export const TASK_STEP = { tasks: 1_000, price: 10, annual: 8.5, max: 100 } as const;
/** One press of + on a card adds 1x usage: this many task steps. */
export const USAGE_STEP = USAGE_TASKS / TASK_STEP.tasks;
/** A card's usage with its extra task steps: Starter with 2 steps is 2x. */
export const usageOn = (plan: PlanId, taskSteps = 0): number => (PLAN_USAGE[plan] ?? 0) + taskSteps / USAGE_STEP;
export const stepPrice = (steps: number, interval: Interval) => steps * (interval === "year" ? TASK_STEP.annual : TASK_STEP.price);
/** Extra prompts checked daily, sold in steps on top of a paid plan (pricing v8; Extras.prompts holds the prompts). Yearly is 15% off. */
export const PROMPT_STEP = { prompts: 25, price: 15, annual: 12.75, max: 40 } as const;
export const promptStepPrice = (steps: number, interval: Interval) => steps * (interval === "year" ? PROMPT_STEP.annual : PROMPT_STEP.price);
/** A card's whole price: the plan, plus its prompt and task steps. US dollars a month. */
export function cardPrice(plan: PlanId, interval: Interval, promptSteps: number, taskSteps: number): number {
  return priceOf(plan, interval) + promptStepPrice(promptSteps, interval) + stepPrice(taskSteps, interval);
}

/** The bigger plan that has at least as much for no more than this card costs, so nobody pays more for less. */
export function betterPlan(plan: PlanId, interval: Interval, promptSteps: number, taskSteps: number): PlanId | null {
  const price = cardPrice(plan, interval, promptSteps, taskSteps);
  const up = SELF_SERVE.slice(SELF_SERVE.indexOf(plan) + 1).filter((id) => {
    const p = PLANS[id];
    return priceOf(id, interval) <= price && p.tasksPerMonth >= PLANS[plan].tasksPerMonth + taskSteps * TASK_STEP.tasks && p.prompts >= PLANS[plan].prompts + promptSteps * PROMPT_STEP.prompts;
  });
  return up[0] ?? null;
}

/** What a one-toolset v7 or v8 plan leaves out: SEO Research only tracks no prompts; AI Visibility only has no Writer or Content Plan. */
function oneToolset(p: Plan, track: Track, visTasks: Partial<Record<PlanId, number>>): Plan {
  if (track === "seo") return { ...p, prompts: 0, checkNowPerDay: 0 };
  return { ...p, writer: "none", articlesPerMonth: 0, draftsPerBrand: 0, plansPerMonth: 0, tasksPerMonth: visTasks[p.id] ?? p.tasksPerMonth };
}
/** Pricing v5 Starter's limits for each toolset: the AI Visibility side tracks prompts, the Organic Research side gets the tasks. */
const STARTER: Record<Track, Partial<Plan>> = {
  visibility: { prompts: 50, tasksPerMonth: 300 },
  seo: { prompts: 0, checkNowPerDay: 0, tasksPerMonth: 3_000 },
};
/** Which toolsets a plan opens. A picked toolset (Extras.track: a one-toolset v7 or v8 plan, or a v5 Starter) limits it. */
export function access(plan: PlanId, track?: Track | null): Record<Track, boolean> {
  if (track && SELF_SERVE.includes(plan)) return { visibility: track === "visibility", seo: track === "seo" };
  return { visibility: true, seo: true };
}

/** Task packs to buy when a month's tasks run out. They never expire. */
export const TASK_PACKS = [
  { id: "t1k", tasks: 1_000, price: 12 },
  { id: "t5k", tasks: 5_000, price: 55 },
  { id: "t20k", tasks: 20_000, price: 199 },
] as const;
export type PackId = (typeof TASK_PACKS)[number]["id"];

/**
 * The plan that really applies. There is no Free plan to fall back to (pricing v7): a trial that ended, or a canceled
 * plan, goes read-only until someone picks a plan, and keeps its data. Workspaces already on Free keep it.
 */
export function effectivePlan(plan: PlanId, status: string, trialEndsAt: string | null): { plan: PlanId; status: string } {
  const trialOver = plan === "trial" && trialEndsAt !== null && Date.parse(trialEndsAt) < Date.now();
  if (trialOver || status === "canceled") return { plan, status: "read_only" };
  return { plan, status };
}

/** Stripe Checkout needs a trial to end at least 48 hours out. The extra hour covers the time to open it. */
const MIN_FREE_MS = 49 * 3_600_000;

/**
 * When a plan picked during the free trial is first charged: when the trial ends, or in 49 hours when less than that is
 * left. Null means it's charged right away (the trial is over, or this isn't a trial).
 */
export function firstChargeAt(plan: PlanId, trialEndsAt: string | null, now = Date.now()): Date | null {
  const end = plan === "trial" && trialEndsAt ? Date.parse(trialEndsAt) : 0;
  return end > now ? new Date(Math.max(end, now + MIN_FREE_MS)) : null;
}

/** A plan bought once on AppSumo. It has no monthly price, and only AppSumo moves it up or down. */
export const LIFETIME: LifetimeId[] = ["lifetime1", "lifetime2", "lifetime3", "lifetime4", "lifetime5", "lifetime6"];
export const isLifetime = (plan: PlanId): plan is LifetimeId => (LIFETIME as PlanId[]).includes(plan);

/**
 * Whether an AppSumo license may go on this workspace: a trial, Free, or one that's read-only. A workspace that already
 * pays, or has a plan we set by hand, keeps it.
 */
export function canTakeLicense(w: { plan: PlanId; plan_status: string; trial_ends_at: string | null }): boolean {
  const now = effectivePlan(w.plan, w.plan_status, w.trial_ends_at);
  return now.plan === "trial" || now.plan === "free" || now.status === "read_only";
}

/** The plans on the pricing page, in order. */
export const LADDER: PlanId[] = ["foundation", "scale", "agency", "enterprise"];

/** Paid extras on top of a plan. Stored on the workspace as counts. */
// partner: the workspace may use the partner API (supabase/098_partner.sql). We set it by hand; billing keeps it.
// tasks: extra steps of 1,000 tasks a month (TASK_STEP), bought with the plan. prompts: extra prompts (PROMPT_STEP steps from v8 on,
// or set by hand). engines: the AIs picked on a plan with enginePicks. track: the one toolset a v7 or v8 plan, or a v5 Starter, opens. limitsFrom: an older price's limits.
export type Extras = { prompts?: number; brands?: number; seats?: number; tasks?: number; daily?: boolean; track?: Track; trackAt?: string; limitsFrom?: "v5" | "v7" | "v8" | "v9"; partner?: boolean; engines?: string[] };

/** The prompt steps bought with a plan. Older prices (before v8) sold none: their extra prompts were set by hand. */
export const promptStepsOf = (x: Extras): number => (x.limitsFrom === "v5" || x.limitsFrom === "v7" ? 0 : Math.max(0, Math.floor(Number(x.prompts ?? 0) / PROMPT_STEP.prompts)));

/** What a workspace can use: its plan plus any extras. */
export function limitsFor(plan: PlanId, extras: Extras = {}): Plan {
  const v5 = extras.limitsFrom === "v5" ? PLANS_V5[plan] : undefined;
  const v7 = extras.limitsFrom === "v7" ? PLANS_V7[plan] : undefined;
  const v8 = extras.limitsFrom === "v8" ? PLANS_V8[plan] : undefined;
  const v9 = extras.limitsFrom === "v9" ? PLANS_V9[plan] : undefined;
  const sold = v5 ?? v7 ?? v8 ?? v9 ?? PLANS[plan] ?? PLANS.trial;
  const p: Plan = v5 ? (plan === "foundation" ? { ...sold, ...STARTER[extras.track ?? "visibility"] } : sold) : extras.track && SELF_SERVE.includes(plan) ? oneToolset(sold, extras.track, v7 ? VIS_TASKS_V7 : VIS_TASKS_V8) : sold;
  return {
    ...p,
    tasksPerMonth: p.tasksPerMonth + Math.max(0, Math.floor(extras.tasks ?? 0)) * TASK_STEP.tasks,
    prompts: p.prompts + (extras.prompts ?? 0),
    brands: extras.partner === true ? PARTNER_BRANDS : p.brands + (extras.brands ?? 0),
    partner: extras.partner === true,
    seats: p.seats + (extras.seats ?? 0),
    checkEvery: extras.daily ? 1 : p.checkEvery,
    engines: p.enginePicks && extras.engines?.length ? extras.engines.slice(0, p.enginePicks) : p.engines,
  };
}

/** AI answers a day the workspace may use: every prompt on every AI, plus on-demand checks. */
export const dailyAnswers = (l: Plan, engines = l.engines?.length ?? 6) => (l.prompts + l.checkNowPerDay) * engines;

/**
 * How many of each brand's prompts the plan checks, in the order the brands were added.
 * After a downgrade, brands and prompts past the plan's limits are paused, never deleted.
 */
export function promptAllowance(brands: { id: string; prompts: string[] | null }[], limits: Pick<Plan, "brands" | "prompts">) {
  const out = new Map<string, number>();
  let left = limits.prompts;
  brands.forEach((b, i) => {
    const n = i < limits.brands ? Math.max(0, Math.min(b.prompts?.length ?? 0, left)) : 0;
    out.set(b.id, n);
    left -= n;
  });
  return out;
}

/** True when a brand's daily check is due today. Weekly plans spread their brands over the week. */
export function checkDue(brandSeed: number, every: number, day = Math.floor(Date.now() / 864e5)) {
  return every <= 1 || (day + brandSeed) % every === 0;
}

/** The first plan that includes a counted allowance, for "starts on Scale". */
export const firstWith = (m: Metric) => LADDER.find((id) => METRICS[m].limit(PLANS[id]) > 0) ?? null;

/** The next plan up, for the Boost button. */
export function nextPlan(plan: PlanId): PlanId | null {
  if (plan === "free") return "foundation";
  const i = LADDER.indexOf(plan === "trial" ? "foundation" : plan === "legacy" || plan === "thrive" ? "scale" : plan);
  return i >= 0 && i < LADDER.length - 2 ? LADDER[i + 1] : null; // Enterprise is sold by talking to us
}

/** The counted allowances, by name. */
export type Metric = "tasks" | "checknow" | "pageviews";
export const METRICS: Record<Metric, { label: string; period: "month" | "day"; limit: (l: Plan) => number }> = {
  tasks: { label: "tasks", period: "month", limit: (l) => l.tasksPerMonth },
  checknow: { label: "on-demand checks", period: "day", limit: (l) => l.checkNowPerDay },
  pageviews: { label: "tracked visits", period: "month", limit: (l) => l.pageviewsPerMonth },
};

/**
 * The start of the billing month that holds `at`, for a plan that started on `anchor`.
 * A plan bought on the 31st resets on the last day of shorter months.
 */
export function cycleStart(anchor: Date, at = new Date()) {
  const day = anchor.getUTCDate();
  const on = (y: number, m: number) => new Date(Date.UTC(y, m, Math.min(day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));
  let start = on(at.getUTCFullYear(), at.getUTCMonth());
  if (start > at) start = on(at.getUTCFullYear(), at.getUTCMonth() - 1);
  return start;
}

/** The next reset of a billing month. */
export function cycleEnd(anchor: Date, at = new Date()) {
  const s = cycleStart(anchor, at);
  const day = anchor.getUTCDate();
  const y = s.getUTCFullYear();
  const m = s.getUTCMonth() + 1;
  return new Date(Date.UTC(y, m, Math.min(day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));
}

/**
 * The counting window for a metric, in UTC. Daily ones: "2026-10-09".
 * Monthly ones follow the billing date when there is one ("2026-10-14"), else the calendar month ("2026-10").
 */
export function periodOf(m: Metric, at = new Date(), anchor?: string | null) {
  if (METRICS[m].period === "day") return at.toISOString().slice(0, 10);
  return anchor ? cycleStart(new Date(anchor), at).toISOString().slice(0, 10) : at.toISOString().slice(0, 7);
}

/** Plans sold by card, and the Stripe price lookup key for each. */
export const SELF_SERVE: PlanId[] = ["foundation", "scale", "agency"];
export type Interval = "month" | "year";
// v10 prices follow pricing v10: one key per plan and period, like arrowsterr_v10_scale_month. Older keys (v3 to v9 and
// unversioned) still map, so earlier subscribers keep their plan: `version` below 6 keeps v5 limits, 6 or 7 keeps v7
// limits, 8 keeps v8 limits and 9 keeps v9 limits (Extras.limitsFrom). v7 and v8 keys also name a mix (arrowsterr_v8_scale_seo_month).
export const PRICE_VERSION = 10;
/** The add-ons cost the same as in v9, so v10 sells them on the v9 prices. */
export const ADDON_VERSION = 9;
export const lookupKey = (plan: PlanId, interval: Interval) => `arrowsterr_v${PRICE_VERSION}_${plan}_${interval}`;
/** The extra-tasks price, sold by quantity: one unit is one TASK_STEP a month. */
export const tasksLookupKey = (interval: Interval) => `arrowsterr_v${ADDON_VERSION}_tasks_${interval}`;
export const isTasksLookup = (key: string | null | undefined) => /^arrowsterr_v\d+_tasks_(month|year)$/.test(key ?? "");
/** The extra-prompts price (pricing v8), sold by quantity: one unit is one PROMPT_STEP checked daily. */
export const promptsLookupKey = (interval: Interval) => `arrowsterr_v${ADDON_VERSION}_prompts_${interval}`;
export const isPromptsLookup = (key: string | null | undefined) => /^arrowsterr_v\d+_prompts_(month|year)$/.test(key ?? "");
/** True for an add-on price that sits next to the plan on a subscription. */
export const isAddonLookup = (key: string | null | undefined) => isTasksLookup(key) || isPromptsLookup(key);
export function planOfLookup(key: string | null | undefined): { plan: PlanId; interval: Interval; version: number; mix: Mix } | null {
  const m = /^arrowsterr_(?:v(\d+)_)?([a-z]+)_(?:(both|visibility|seo)_)?(month|year)$/.exec(key ?? "");
  if (!m || ![...SELF_SERVE, "thrive"].includes(m[2] as PlanId)) return null;
  return { plan: m[2] as PlanId, interval: m[4] as Interval, version: m[1] ? Number(m[1]) : 0, mix: (m[3] as Mix | undefined) ?? "both" };
}
