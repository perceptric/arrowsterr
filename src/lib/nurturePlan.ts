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

import type { PlanId } from "./plans.ts";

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

const PAYING = new Set<PlanId>(["foundation", "scale", "agency", "enterprise", "thrive", "legacy"]);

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
    ...(c.contentPlans ? [] : [{ title: "Content Plan", meta: "The pages to write so AI quotes you, closest to a sale first", url: `${app}/calendar` }]),
    ...(c.research ? [] : [{ title: "Keyword and competitor research", meta: "What people search on Google, and what your competitors rank for", url: `${app}/research/domains` }]),
    ...(c.drafts ? [] : [{ title: "A first draft", meta: "Research, outline and article in your brand's voice", url: `${app}/calendar` }]),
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
