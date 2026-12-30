// Which getting-started email a new workspace gets next, if any. Pure, so tests can walk every path.
// The sender (src/lib/nurture.ts) loads the state; the words live in src/lib/emails.ts. Plan: docs/emails.md.
//
// The trial is 7 days, so its steps are a priority list: the first one that's due and not done goes out.
// Day  Email       Sends when
// 0    welcome     15 minutes after the workspace is made
// 1    nobrand     still no brand
// 2    firstlook   the first answers are in
// 2-5  zippie      on the trial, answers are in, nobody has chatted with Zippie yet
// 2-6  prompts     fewer than 10 prompts
// 3    plan        on the trial and no Content Plan yet
// 3+   research    on the trial, a brand exists and nobody has run a keyword, domain, backlink or gap lookup yet
// 3+   draft       on the trial, a Content Plan exists and no draft yet
// 4    (trial3)    the existing "3 days left" email (src/lib/nudges.ts)
// 7+   trialover   the trial just ended and the workspace is read-only until it picks a plan
// 14   upgrade     on Free and seen in the last 7 days
// 14   help        on Free and not seen in the last 7 days
// 21+  winback     not seen for 21 days, at most once every 90 days
//
// At most one of these a day, never on a day another app email went out, and only 9:00 to 18:00 in the workspace's
// time zone (the welcome goes out right away). Paying workspaces only get the setup emails. Plan: docs/email-flows-plan.md.

import { CONTENT_SLUGS } from "./contentRoutes.ts";
import { LIFETIME, type PlanId } from "./plans.ts";

export const NURTURE_STEPS = ["welcome", "nobrand", "firstlook", "zippie", "prompts", "plan", "research", "draft", "trialover", "upgrade", "help", "winback"] as const;
export type NurtureStep = (typeof NURTURE_STEPS)[number];

export type NurtureState = {
  /** Hours since the workspace was made. */
  ageHours: number;
  /** The plan in force now. A trial that ended stays "trial" and goes read-only (trialEndedHours says when). */
  plan: PlanId;
  /** The plan column, which still says trial after a trial ends. */
  storedPlan: PlanId;
  /** Hours since the trial ended, or null when there's no ended trial. */
  trialEndedHours: number | null;
  brands: number;
  prompts: number;
  hasAnswers: boolean;
  contentPlans: number;
  /** Chats anyone in the workspace has had with Zippie. */
  zippieChats: number;
  /** Drafts the Writer has started in the workspace. */
  drafts: number;
  /** Keyword, domain, backlink and keyword gap lookups the workspace has paid for. */
  research: number;
  /** Days since the person was last seen in the app, or null when never recorded. */
  idleDays: number | null;
  /** The hour now in the workspace's time zone, 0 to 23. */
  localHour: number;
  /** Steps already sent (winback only counts when sent in the last 90 days). */
  sent: ReadonlySet<string>;
  /** Another app email (a nurture step or trial3) went out to this workspace in the last 20 hours. */
  sentRecently: boolean;
};

/** The `cost_ledger` actions that count as using Research. Lookups served from the cache aren't logged, so they don't count. */
export const RESEARCH_ACTIONS = ["keyword research", "domain research", "backlink research", "keyword gap"];

const PAYING = new Set<PlanId>(["foundation", "scale", "agency", "enterprise", "thrive", "legacy", ...LIFETIME]);

export function pickStep(s: NurtureState): NurtureStep | null {
  const days = s.ageHours / 24;
  const due = (k: NurtureStep) => !s.sent.has(k);
  if (due("welcome") && s.ageHours >= 0.25 && days < 2) return "welcome";
  if (s.sentRecently || s.localHour < 9 || s.localHour >= 18) return null;

  if (due("nobrand") && s.brands === 0 && days >= 1 && days < 4) return "nobrand";
  if (due("firstlook") && s.brands > 0 && s.hasAnswers && days >= 2 && days < 6) return "firstlook";
  const trialOn = s.plan === "trial" && s.trialEndedHours === null;
  if (due("zippie") && trialOn && s.brands > 0 && s.hasAnswers && s.zippieChats === 0 && days >= 2 && days < 6) return "zippie";
  if (due("prompts") && s.brands > 0 && s.prompts < 10 && days >= 3 && days < 7) return "prompts";
  if (PAYING.has(s.plan)) return null;

  if (due("plan") && trialOn && s.brands > 0 && s.contentPlans === 0 && days >= 3) return "plan";
  if (due("research") && trialOn && s.brands > 0 && s.research === 0 && days >= 3) return "research";
  if (due("draft") && trialOn && s.contentPlans > 0 && s.drafts === 0 && days >= 3) return "draft";
  if (due("trialover") && s.storedPlan === "trial" && s.trialEndedHours !== null && s.trialEndedHours < 72) return "trialover";
  if (s.plan === "free" && days >= 14 && days < 18 && due("upgrade") && due("help")) return s.idleDays !== null && s.idleDays <= 7 ? "upgrade" : "help";
  if (due("winback") && days >= 21 && s.hasAnswers && s.idleDays !== null && s.idleDays >= 21) return "winback";
  return null;
}

/**
 * What the trial includes that nobody in the workspace has tried yet, for the "3 days left" email. In the order
 * features build on each other (docs/email-flows-plan.md, section 4), at most four.
 */
export function untriedInTrial(c: { zippieChats: number; contentPlans: number; research: number; drafts: number }, app: string): { title: string; meta: string; url: string }[] {
  return [
    ...(c.zippieChats ? [] : [{ title: "Ask Zippie", meta: "Ask why AI picks a competitor and get an answer from your own data", url: `${app}/home` }]),
    ...(c.contentPlans ? [] : [{ title: "Content Plan", meta: "The pages to write so AI quotes you, closest to a sale first", url: `${app}${CONTENT_SLUGS.plan}` }]),
    ...(c.research ? [] : [{ title: "Keyword and competitor research", meta: "What people search on Google, and what your competitors rank for", url: `${app}/research/domains` }]),
    ...(c.drafts ? [] : [{ title: "A first draft", meta: "Research, outline and article in your brand's voice", url: `${app}${CONTENT_SLUGS.plan}` }]),
  ].slice(0, 4);
}

/** A few prompts worth tracking that the brand doesn't have yet, from its topics, buyers and competitors. */
export function promptIdeas(b: { name: string; topics: string[]; customers?: string | null; competitors: string[]; existing: string[]; year: number }): { prompt: string; stage: string }[] {
  const topic = b.topics.map((t) => t.trim().toLowerCase()).find((t) => t.length > 2 && t.length < 60);
  const buyer = (b.customers ?? "").split(/[,;]/)[0]?.trim().toLowerCase();
  const competitor = b.competitors.map((c) => c.trim()).find((c) => c && c.toLowerCase() !== b.name.toLowerCase());
  const ideas: { prompt: string; stage: string }[] = [
    ...(topic && buyer && buyer.length < 50 ? [{ prompt: `best ${topic} for ${buyer}`, stage: "bofu" }] : []),
    ...(topic ? [{ prompt: `best ${topic} in ${b.year}`, stage: "bofu" }] : []),
    ...(competitor ? [{ prompt: `${competitor} alternatives`, stage: "bofu" }, { prompt: `${b.name} vs ${competitor}`, stage: "mofu" }] : []),
    { prompt: `is ${b.name} worth it`, stage: "mofu" },
    ...(topic ? [{ prompt: `how to choose ${/^[aeiou]/.test(topic) ? "an" : "a"} ${topic.replace(/s$/, "")}`, stage: "tofu" }] : []),
  ];
  const have = new Set(b.existing.map((p) => p.trim().toLowerCase()));
  const seen = new Set<string>();
  return ideas.filter((i) => !have.has(i.prompt.toLowerCase()) && !seen.has(i.prompt) && seen.add(i.prompt)).slice(0, 4);
}

/** A list item's name: a plain string, or the `name` of a card such as a competitor card. */
const nameOf = (x: unknown) => (x && typeof x === "object" ? String((x as { name?: unknown }).name ?? "") : String(x ?? ""));

/** The items in a brand profile list, which is a comma-separated string or an array of strings or cards. */
export const listOf = (v: unknown): string[] =>
  (Array.isArray(v) ? v.map(nameOf) : typeof v === "string" ? v.split(",") : []).map((x) => x.trim()).filter(Boolean);

/** The brand's competitors that have a website, as name and bare domain, from its competitor cards. */
export function competitorSites(v: unknown, own?: string | null): { name: string; domain: string }[] {
  const bare = (d: string) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
  const mine = own ? bare(own) : "";
  const seen = new Set<string>();
  return (Array.isArray(v) ? v : [])
    .map((x) => (x && typeof x === "object" ? { name: String((x as { name?: unknown }).name ?? "").trim(), domain: bare(String((x as { domain?: unknown }).domain ?? "")) } : null))
    .filter((x): x is { name: string; domain: string } => Boolean(x && x.domain.includes(".") && x.domain !== mine && !seen.has(x.domain) && seen.add(x.domain)))
    .map((x) => ({ name: x.name || x.domain, domain: x.domain }));
}

// ─────────────── after the first week (docs/email-flows-plan.md, sections 3.2, 3.3, 3.6 and 3.7) ───────────────
// pickJourney runs when pickStep has nothing to send. It covers the trial that ended, the paying run (one feature a
// week for the first ten weeks, picked by toolset and plan), growing (an upsell at most every 14 days) and the
// win-back for paying workspaces. Pure, so tests can walk every path. The sender is src/lib/nurture.ts.

export const JOURNEY_STEPS = [
  "stillhere",
  "lastlook",
  "pcompetitors",
  "pplan",
  "psources",
  "pvoice",
  "rdomains",
  "pdraft",
  "psearchconsole",
  "rkeywords",
  "ppublish",
  "preports",
  "pskills",
  "rgap",
  "pautopilot",
  "pchat",
  "rbacklinks",
  "pshopping",
  "pmcp",
  "pteam",
  "promptsfull",
  "morebrands",
  "whitelabel",
  "alertsapi",
  "pwinback",
] as const;
export type JourneyStep = (typeof JOURNEY_STEPS)[number];

/** The paying run in section 3.3, paced at one a week. */
export const RUN_STEPS: readonly JourneyStep[] = JOURNEY_STEPS.filter((k) => /^(p|r)/.test(k) && k !== "pwinback" && k !== "promptsfull");

/** The upsells in section 3.6. They share one pace: at most one every 14 days. */
export const UPSELLS: readonly JourneyStep[] = ["promptsfull", "morebrands", "whitelabel", "alertsapi"];

export type JourneyState = {
  ageHours: number;
  plan: PlanId;
  storedPlan: PlanId;
  trialEndedHours: number | null;
  /** The toolsets the plan opens (`access()` in plans.ts). */
  open: { visibility: boolean; seo: boolean };
  brands: number;
  brandLimit: number;
  prompts: number;
  promptLimit: number;
  /** The most competitors on any one brand. */
  competitors: number;
  hasAnswers: boolean;
  searchConsole: boolean;
  reportSchedules: number;
  chatHook: boolean;
  /** A brand that sells online and hasn't turned on AI Shopping. */
  shopOff: boolean;
  contentPlans: number;
  voice: boolean;
  drafts: number;
  cms: boolean;
  published: number;
  autopilot: boolean;
  research: { keywords: number; domains: number; backlinks: number; gap: number };
  zippieChats: number;
  skillUses: number;
  mcp: boolean;
  members: number;
  seats: number;
  idleDays: number | null;
  localHour: number;
  sent: ReadonlySet<string>;
  sentRecently: boolean;
  /** Days since the last paying-run email (a "p" or "r" step), or null when none went out. */
  lastRunDays: number | null;
  /** Days since the last upsell, or null when none went out. */
  lastUpsellDays: number | null;
};

const PRO_UP = new Set<PlanId>(["scale", "agency", "enterprise"]);
const UPGRADE_UP = new Set<PlanId>(["foundation", "scale"]);

export function pickJourney(s: JourneyState): JourneyStep | null {
  if (s.sentRecently || s.localHour < 9 || s.localHour >= 18) return null;
  const days = s.ageHours / 24;
  const due = (k: JourneyStep) => !s.sent.has(k);

  // After the trial, unpaid: two notes, then nothing more.
  if (s.storedPlan === "trial" && s.trialEndedHours !== null) {
    const ended = s.trialEndedHours / 24;
    if (due("stillhere") && ended >= 14 && ended < 17) return "stillhere";
    if (due("lastlook") && ended >= 30 && ended < 33) return "lastlook";
    return null;
  }
  if (!PAYING.has(s.plan)) return null;

  // Away for three weeks: the win-back, at most once every 90 days (the sender clears "pwinback" after that).
  if (due("pwinback") && s.hasAnswers && s.idleDays !== null && s.idleDays >= 21) return "pwinback";

  // The paying run: weeks 1 to 10, one email a week, in the order features build on (section 4).
  const v = s.open.visibility;
  const o = s.open.seo;
  const run: [JourneyStep, boolean][] = [
    ["pcompetitors", v && s.brands > 0 && s.competitors < 3],
    ["pplan", o && s.brands > 0 && s.contentPlans === 0],
    ["psources", v && s.hasAnswers],
    ["pvoice", o && s.contentPlans > 0 && !s.voice],
    ["rdomains", o && s.brands > 0 && s.research.domains === 0],
    ["pdraft", o && s.contentPlans > 0 && s.drafts === 0],
    ["psearchconsole", s.brands > 0 && !s.searchConsole],
    ["rkeywords", o && s.research.keywords === 0],
    ["ppublish", o && s.drafts > 0 && !s.cms],
    ["preports", v && s.hasAnswers && s.reportSchedules === 0],
    ["pskills", s.zippieChats > 0 && s.skillUses === 0],
    ["rgap", o && s.brands > 0 && s.research.gap === 0],
    ["pautopilot", o && s.published >= 2 && !s.autopilot],
    ["pchat", v && PRO_UP.has(s.plan) && !s.chatHook],
    ["rbacklinks", o && s.research.backlinks === 0],
    ["pshopping", v && s.shopOff],
    ["pmcp", !s.mcp],
    ["pteam", s.members === 1 && s.seats > 1],
  ];
  if (days < 70 && (s.lastRunDays === null || s.lastRunDays >= 7)) {
    const next = run.find(([k, when]) => when && due(k));
    if (next) return next[0];
  }

  // Growing: only when the need is real, at most one upsell every 14 days.
  if (s.lastUpsellDays === null || s.lastUpsellDays >= 14) {
    if (due("promptsfull") && v && s.promptLimit > 0 && s.prompts >= s.promptLimit) return "promptsfull";
    if (due("morebrands") && s.plan !== "enterprise" && s.brands >= s.brandLimit) return "morebrands";
    if (due("whitelabel") && UPGRADE_UP.has(s.plan) && s.reportSchedules >= 2) return "whitelabel";
    if (due("alertsapi") && s.plan === "foundation" && days >= 30 && s.idleDays !== null && s.idleDays <= 7) return "alertsapi";
  }
  return null;
}
