import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CONTENT_SLUGS, SITES_SLUG } from "./contentRoutes";
import type { Chat } from "./chats";
import { flatPrompts, listRuns, topicsOf, type Brand } from "./db";
import type { EmailExtra } from "./email";
import { appUrl, type Email } from "./emailKit";
import { contentPlanEmail, firstDraftEmail, firstLookEmail, helpEmail, noBrandEmail, promptsEmail, researchEmail, trialOverEmail, upgradeEmail, welcomeEmail, winBackEmail, zippieEmail, zippieQuestion, type Footer, type Sign } from "./emails";
import { ENGINES } from "./engines";
import { entitlement } from "./entitlements";
import { brandStats } from "./metrics";
import { emailTips } from "./notify";
import { isPartnerBrand } from "./partnerBrand";
import { competitorSites, listOf, pickJourney, pickStep, promptIdeas, RESEARCH_ACTIONS, RUN_STEPS, UPSELLS, type JourneyState, type JourneyStep, type NurtureStep } from "./nurturePlan";
import { PLANS, PROMPT_STEP, TASK_COST, type Plan, type PlanId } from "./plans";
import {
  alertsApiEmail,
  autopilotEmail,
  chatAlertsEmail,
  competitorsEmail,
  lastLookEmail,
  mcpEmail,
  moreBrandsEmail,
  promptsFullEmail,
  publishEmail,
  reportScheduleEmail,
  searchConsoleEmail,
  shoppingEmail,
  skillsEmail,
  sourcesEmail,
  stillHereEmail,
  teamEmail,
  voiceEmail,
  whiteLabelEmail,
} from "./journeyEmails";
import { researchToolEmail, type ResearchTool } from "./emails";
import type { Source } from "./sources";
import { weekOf, type Metric } from "./visibility";

// Getting-started emails for a new workspace's first weeks, sent to the person who made it. Which one goes out
// when: src/lib/nurturePlan.ts. The words: src/lib/emails.ts. Runs about hourly with the other nudges.
//
// Settings (all optional):
//   NURTURE_START       only workspaces made on or after this time get them (default 2026-11-19), so older ones never do
//   NURTURE_SIGN_NAME   a person's name to sign the welcome and help emails and send them from ("Sam at Arrowsterr")
//   NURTURE_SIGN_ROLE   the line under that name (default "Arrowsterr")
//   NURTURE_REPLY_TO    where replies go (default support@arrowsterr.com)
//   NURTURE_OFF=1       stops them

const HOUR = 36e5;
const DAY = 864e5;
const WINBACK_EVERY = 90 * DAY;

const start = () => process.env.NURTURE_START?.trim() || "2026-11-19T00:00:00Z";
export const signer = (): Sign | null => {
  const name = process.env.NURTURE_SIGN_NAME?.trim();
  return name ? { name, role: process.env.NURTURE_SIGN_ROLE?.trim() || "Arrowsterr" } : null;
};
export const sendExtra = (personal: boolean): EmailExtra => {
  const s = signer();
  return { replyTo: process.env.NURTURE_REPLY_TO?.trim() || "support@arrowsterr.com", ...(personal && s ? { fromName: `${s.name} at Arrowsterr` } : {}) };
};

/** Emails that count toward "one a day": getting-started steps, the trial email and playbook lessons. */
const isLifecycle = (kind: string) => kind.startsWith("nurture:") || kind.startsWith("playbook:") || kind === "trial3";

type Ws = { id: string; name: string; plan: PlanId; trial_ends_at: string | null; created_by: string; created_at: string; timezone?: string | null };
type BrandRow = Pick<Brand, "id" | "name" | "domain" | "prompts" | "topics"> & { profile: Record<string, unknown> | null };

function hourIn(tz: string | null | undefined) {
  try {
    return Number(new Intl.DateTimeFormat("en-US", { timeZone: tz || "UTC", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  } catch {
    return new Date().getUTCHours();
  }
}

const promptsOf = (b: BrandRow) => flatPrompts(topicsOf({ prompts: b.prompts ?? [], topics: b.topics ?? [] }));
const topicNames = (b: BrandRow) => [...(b.topics ?? []).map((t) => t?.name).filter((t): t is string => Boolean(t)), ...listOf(b.profile?.products)];

/** The plans compared in the trial-over email: what the trial had, Starter and Pro. */
function planRows(cols: Plan[]) {
  const engines = (p: Plan) => (p.engines ? String(p.engines.length) : `All ${ENGINES.length}`);
  return [
    { label: "AIs checked", values: cols.map(engines) },
    { label: "Frequency", values: cols.map((p) => (p.checkEvery === 1 ? "Daily" : p.checkEvery === 7 ? "Weekly" : `Every ${p.checkEvery} days`)) },
    { label: "Prompts", values: cols.map((p) => String(p.prompts)) },
    { label: "Competitors", values: cols.map((p) => String(p.competitors)) },
    { label: "Days of history", values: cols.map((p) => String(p.historyDays)) },
    { label: "Monthly Content Plans", values: cols.map((p) => (p.plansPerMonth ? String(p.plansPerMonth) : "None")) },
  ];
}

/** The first answers: share of answers per brand, and one answer to show, preferring one that skipped the brand. */
function firstLook(chats: Chat[], brand: BrandRow) {
  const answered = chats.filter((c) => !c.error && (c.answered || c.text) && c.shown !== false);
  if (!answered.length) return null;
  const stats = brandStats(answered, { name: brand.name, domain: brand.domain ?? "" });
  const me = stats.find((s) => s.isYou);
  const top = stats.filter((s) => !s.isYou && s.mentions > 0).slice(0, 4).map((s) => ({ name: s.name, visibility: s.visibility }));
  const same = (n: string) => n.trim().toLowerCase() === brand.name.trim().toLowerCase();
  const withBrands = answered.filter((c) => c.brands.length >= 2);
  const pick = withBrands.find((c) => !c.brands.some((b) => same(b.name))) ?? withBrands.find((c) => c.brands.some((b) => same(b.name)));
  const example = pick
    ? { engine: pick.engine, prompt: pick.prompt, names: [...pick.brands].sort((a, b) => a.position - b.position).map((b) => b.name), youNamed: pick.brands.some((b) => same(b.name)) }
    : null;
  return { visibility: me?.visibility ?? 0, answers: answered.length, top, example };
}

async function metrics(db: SupabaseClient, brandId: string, days: number) {
  const since = new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
  const { data } = await db.from("daily_metrics").select("day, engine, named, is_you, answers, mentions").eq("brand_id", brandId).gte("day", since);
  return (data ?? []) as Metric[];
}

/** Build the email for one step, or null when there's nothing worth sending (no answers yet, say). */
async function build(db: SupabaseClient, step: NurtureStep, w: Ws, ctx: { plan: Plan; brands: BrandRow[]; prompts: number; hasAnswers: boolean; contentPlans: number; lastSeen: Date | null }): Promise<((f: Footer) => Email) | null> {
  const app = appUrl();
  const brand = ctx.brands[0];
  const sign = signer();
  const onTrial = ctx.plan.id === "trial" && w.trial_ends_at ? new Date(w.trial_ends_at) : null;
  const today = new Date().toISOString().slice(0, 10);

  switch (step) {
    case "welcome": {
      const steps = [
        { title: "Workspace", done: true },
        { title: "Brand", meta: "Paste your website and Arrowsterr does the rest", done: ctx.brands.length > 0 },
        { title: "First answers", meta: "From every AI, usually within a day", done: ctx.hasAnswers },
        { title: "10 prompts", meta: "The questions your buyers ask AI", done: ctx.prompts >= 10 },
        { title: "Content Plan", meta: "The pages to write so AI quotes you", done: ctx.contentPlans > 0 },
      ];
      return (f) => welcomeEmail({ brand: brand?.name ?? null, steps, trialEnds: onTrial, url: brand ? `${app}/prompts?brand=${brand.id}` : `${app}/onboarding`, sign }, f);
    }
    case "nobrand":
      return (f) => noBrandEmail({ url: `${app}/onboarding`, sign }, f);
    case "firstlook": {
      if (!brand) return null;
      const runs = await listRuns(db, brand.id, 7).catch(() => []);
      const look = firstLook(runs.flatMap((r) => r.chats ?? []) as Chat[], brand);
      if (!look) return null;
      return (f) => firstLookEmail({ brand: brand.name, ...look, url: `${app}/prompts?brand=${brand.id}` }, f);
    }
    case "prompts": {
      if (!brand) return null;
      const existing = promptsOf(brand);
      const ideas = promptIdeas({ name: brand.name, topics: topicNames(brand), customers: typeof brand.profile?.customers === "string" ? brand.profile.customers : null, competitors: listOf(brand.profile?.competitors), existing, year: new Date().getUTCFullYear() });
      return (f) => promptsEmail({ brand: brand.name, count: existing.length, limit: ctx.plan.prompts, ideas, url: `${app}/prompts?brand=${brand.id}` }, f);
    }
    case "zippie": {
      if (!brand) return null;
      // The competitor AI names most in the first answers, or failing that the first one on the brand's list.
      const runs = await listRuns(db, brand.id, 7).catch(() => []);
      const look = firstLook(runs.flatMap((r) => r.chats ?? []) as Chat[], brand);
      const competitor = (look && look.top[0] && look.top[0].visibility > look.visibility ? look.top[0].name : null) ?? listOf(brand.profile?.competitors)[0] ?? null;
      const question = zippieQuestion(brand.name, competitor);
      return (f) => zippieEmail({ brand: brand.name, competitor, question, taskCost: TASK_COST.ai, tasks: ctx.plan.tasksPerMonth, url: `${app}/home?ask=${encodeURIComponent(question)}` }, f);
    }
    case "plan":
      if (!brand) return null;
      // Calendar is where a Content Plan is built (the Build button); /opportunities is an old address for it.
      return (f) => contentPlanEmail({ brand: brand.name, site: brand.domain || brand.name, trialEnds: onTrial, url: `${app}${CONTENT_SLUGS.plan}` }, f);
    case "research":
      if (!brand) return null;
      // The competitors from the brand's profile that have a website, each one click from its report.
      return (f) => researchEmail({ brand: brand.name, competitors: competitorSites(brand.profile?.competitors, brand.domain), taskCost: TASK_COST.domain, tasks: ctx.plan.tasksPerMonth, app }, f);
    case "draft": {
      if (!brand) return null;
      // The top piece still waiting: ready-to-buy first, then the most searched.
      const { data: items } = await db.from("calendar_items").select("keyword, volume, stage").eq("workspace_id", w.id).eq("status", "planned").order("volume", { ascending: false, nullsFirst: false }).limit(30);
      const rank = (x: { stage?: string | null }) => ["bofu", "mofu", "tofu"].indexOf(x.stage ?? "") + 1 || 4;
      const piece = ((items ?? []) as { keyword: string; volume: number | null; stage: string | null }[]).sort((a, b) => rank(a) - rank(b))[0] ?? null;
      const { data: voice } = await db.from("brand_voices").select("distilled_at").eq("brand_id", brand.id).maybeSingle();
      return (f) =>
        firstDraftEmail(
          { brand: brand.name, piece, draftsPerBrand: ctx.plan.draftsPerBrand, voice: Boolean((voice as { distilled_at?: string | null } | null)?.distilled_at), url: `${app}${CONTENT_SLUGS.plan}`, voiceUrl: `${app}/settings/tone-of-voice` },
          f,
        );
    }
    case "trialover": {
      const cols = [PLANS.trial, PLANS.foundation, PLANS.scale];
      return (f) => trialOverEmail({ workspace: w.name, cols: ["Trial", PLANS.foundation.name, PLANS.scale.name], rows: planRows(cols), pick: 1, price: PLANS.foundation.price, annual: PLANS.foundation.annual, url: `${app}/settings/billing` }, f);
    }
    case "upgrade": {
      if (!brand) return null;
      const engines = PLANS.free.engines ?? [...ENGINES];
      const week = weekOf(await metrics(db, brand.id, 14), today);
      const up = PLANS.foundation;
      return (f) =>
        upgradeEmail(
          { brand: brand.name, visibility: week?.visibility ?? null, prompts: ctx.prompts, promptLimit: PLANS.free.prompts, engines, missing: ENGINES.filter((e) => !engines.includes(e)), plan: { name: up.name, price: up.price, prompts: up.prompts, competitors: up.competitors }, url: `${app}/settings/billing` },
          f,
        );
    }
    case "help":
      return (f) => helpEmail({ brand: brand?.name ?? null, url: brand ? `${app}/prompts?brand=${brand.id}` : `${app}/onboarding`, sign }, f);
    case "winback": {
      if (!brand || !ctx.lastSeen) return null;
      const rows = await metrics(db, brand.id, 120);
      const seenDay = ctx.lastSeen.toISOString().slice(0, 10);
      const now = weekOf(rows, today);
      const then = weekOf(rows, seenDay);
      if (!now || !then) return null;
      return (f) => winBackEmail({ brand: brand.name, since: new Date(Date.parse(`${seenDay}T12:00:00Z`) - 7 * DAY), before: then.visibility, now: now.visibility, byEngine: now.byEngine, top: now.top, url: `${app}/prompts?brand=${brand.id}` }, f);
    }
  }
}

/** One workspace: work out its state, pick a step, claim it in email_log and send. True when an email went out. */
async function nurtureOne(db: SupabaseClient, w: Ws): Promise<boolean> {
  // Someone making a second workspace isn't new. Only their first gets these.
  const { data: older } = await db.from("workspaces").select("id").eq("created_by", w.created_by).lt("created_at", w.created_at).limit(1);
  if (older?.length) return false;

  const { data: pref } = await db.from("notification_prefs").select("tips").eq("workspace_id", w.id).eq("user_id", w.created_by).maybeSingle();
  if (pref && (pref as { tips?: boolean }).tips === false) return false;

  const e = await entitlement(w.id);
  // A read-only workspace gets nothing, except a trial that just ended: it gets the trial-over email.
  if (e.readOnly && w.plan !== "trial") return false;

  const now = Date.now();
  const { data: log } = await db.from("email_log").select("kind, sent_at").eq("workspace_id", w.id);
  const rows = (log ?? []) as { kind: string; sent_at: string }[];
  const sent = new Set(
    rows
      .filter((r) => r.kind.startsWith("nurture:"))
      .filter((r) => (r.kind !== "nurture:winback" && r.kind !== "nurture:pwinback") || now - Date.parse(r.sent_at) < WINBACK_EVERY)
      .map((r) => r.kind.slice("nurture:".length)),
  );
  const sentRecently = rows.some((r) => isLifecycle(r.kind) && now - Date.parse(r.sent_at) < 20 * HOUR);

  const { data: brandData } = await db.from("brands").select("id, name, domain, prompts, topics, profile, created_by_key").eq("workspace_id", w.id).order("created_at");
  // A partner's customers' brands are never in these emails (src/lib/partnerBrand.ts).
  const brands = ((brandData ?? []) as (BrandRow & { created_by_key?: string | null })[]).filter((b) => !isPartnerBrand(b));
  const prompts = brands.reduce((n, b) => n + promptsOf(b).length, 0);
  const { data: anyMetric } = brands.length ? await db.from("daily_metrics").select("day").in("brand_id", brands.map((b) => b.id)).limit(1) : { data: [] };
  const { count: contentPlans } = await db.from("keyword_runs").select("id", { count: "exact", head: true }).eq("workspace_id", w.id).neq("status", "failed");
  const { count: zippieChats } = await db.from("ask_threads").select("id", { count: "exact", head: true }).eq("workspace_id", w.id);
  const { count: drafts } = await db.from("writer_drafts").select("id", { count: "exact", head: true }).eq("workspace_id", w.id);
  const { count: research } = await db.from("cost_ledger").select("id", { count: "exact", head: true }).eq("workspace_id", w.id).in("action", RESEARCH_ACTIONS);
  const { data: seen } = await db.from("login_devices").select("last_seen").eq("user_id", w.created_by).order("last_seen", { ascending: false }).limit(1);
  const lastSeen = seen?.[0]?.last_seen ? new Date(seen[0].last_seen as string) : null;
  const trialEnd = w.trial_ends_at ? Date.parse(w.trial_ends_at) : null;

  const first = pickStep({
    ageHours: (now - Date.parse(w.created_at)) / HOUR,
    plan: e.plan,
    storedPlan: w.plan,
    trialEndedHours: w.plan === "trial" && trialEnd !== null && trialEnd < now ? (now - trialEnd) / HOUR : null,
    brands: brands.length,
    prompts,
    hasAnswers: Boolean(anyMetric?.length),
    contentPlans: contentPlans ?? 0,
    zippieChats: zippieChats ?? 0,
    drafts: drafts ?? 0,
    research: research ?? 0,
    idleDays: lastSeen ? (now - lastSeen.getTime()) / DAY : null,
    localHour: hourIn(w.timezone),
    sent,
    sentRecently,
  });
  const ctx = { plan: e.limits, brands, prompts, hasAnswers: Boolean(anyMetric?.length), contentPlans: contentPlans ?? 0, lastSeen };
  let step: NurtureStep | JourneyStep | null = first;
  let mail: ((f: Footer) => Email) | null = null;
  if (first) mail = await build(db, first, w, ctx);
  else {
    // Nothing from the first week: try the rest of the journey (after the trial, the paying run, growing).
    const daysSince = (pick: (k: string) => boolean) => {
      const at = rows.filter((r) => r.kind.startsWith("nurture:") && pick(r.kind.slice("nurture:".length))).map((r) => Date.parse(r.sent_at));
      return at.length ? (now - Math.max(...at)) / DAY : null;
    };
    const signals = await journeySignals(db, w, brands, e.limits.seats);
    const next = pickJourney({
      ageHours: (now - Date.parse(w.created_at)) / HOUR,
      plan: e.plan,
      storedPlan: w.plan,
      trialEndedHours: w.plan === "trial" && trialEnd !== null && trialEnd < now ? (now - trialEnd) / HOUR : null,
      open: e.open,
      brands: brands.length,
      brandLimit: e.limits.brands,
      prompts,
      promptLimit: e.limits.prompts,
      hasAnswers: Boolean(anyMetric?.length),
      contentPlans: contentPlans ?? 0,
      drafts: drafts ?? 0,
      zippieChats: zippieChats ?? 0,
      idleDays: lastSeen ? (now - lastSeen.getTime()) / DAY : null,
      localHour: hourIn(w.timezone),
      sent,
      sentRecently,
      lastRunDays: daysSince((k) => (RUN_STEPS as readonly string[]).includes(k)),
      lastUpsellDays: daysSince((k) => (UPSELLS as readonly string[]).includes(k)),
      ...signals,
    });
    step = next;
    if (next) mail = await buildJourney(db, next, w, ctx, signals);
  }
  if (!step || !mail) return false;

  // The log row goes in first, so two runs at once never send twice. Win-backs repeat at most every 90 days.
  const kind = `nurture:${step}`;
  const period = step === "winback" || step === "pwinback" ? String(Math.floor(now / WINBACK_EVERY)) : "once";
  const { error } = await db.from("email_log").insert({ workspace_id: w.id, kind, period });
  if (error) return false;
  const personal = step === "welcome" || step === "help" || step === "nobrand";
  const n = await emailTips(db, w.id, w.created_by, mail, sendExtra(personal)).catch((err) => {
    console.error(`Nurture ${step} failed:`, err instanceof Error ? err.message : err);
    return 0;
  });
  if (n) return true;
  await db.from("email_log").delete().eq("workspace_id", w.id).eq("kind", kind).eq("period", period);
  return false;
}

type Signals = Omit<JourneyState, "ageHours" | "plan" | "storedPlan" | "trialEndedHours" | "open" | "brands" | "brandLimit" | "prompts" | "promptLimit" | "hasAnswers" | "contentPlans" | "drafts" | "zippieChats" | "idleDays" | "localHour" | "sent" | "sentRecently" | "lastRunDays" | "lastUpsellDays">;

/** What the paying run needs to know: which features the workspace already uses. A missing table counts as unused. */
async function journeySignals(db: SupabaseClient, w: Ws, brands: BrandRow[], seats: number): Promise<Signals> {
  const ws = w.id;
  const ids = brands.map((b) => b.id);
  const count = async (q: PromiseLike<{ count: number | null; error: unknown }>) => {
    const { count: n, error } = await q;
    return error ? 0 : (n ?? 0);
  };
  const head = (table: string) => db.from(table).select("*", { count: "exact", head: true }).eq("workspace_id", ws);
  const since30 = new Date(Date.now() - 30 * DAY).toISOString();
  const tool = (action: string, since?: string) => {
    let q = head("cost_ledger").eq("action", action);
    if (since) q = q.gte("at", since);
    return count(q);
  };
  const [gsc, voices, hooks, reportSchedules, cms, published, keywords, domains, backlinks, gap, skillUses, mcp, members] = await Promise.all([
    ids.length ? db.from("brands").select("id, gsc_property, shop_on").in("id", ids) : Promise.resolve({ data: [] as unknown[], error: null }),
    ids.length ? db.from("brand_voices").select("distilled_at").in("brand_id", ids) : Promise.resolve({ data: [] as unknown[], error: null }),
    db.from("integrations").select("slack_webhook, teams_webhook, discord_webhook").eq("workspace_id", ws).maybeSingle(),
    count(head("report_schedules").eq("active", true)),
    count(head("cms_connections")),
    count(head("calendar_items").not("published_at", "is", null)),
    tool("keyword research"),
    tool("domain research"),
    tool("backlink research"),
    tool("keyword gap", since30),
    count(head("skill_uses")),
    count(head("api_keys").not("last_used_at", "is", null)),
    count(head("workspace_members")),
  ]);
  const brandCols = ((gsc.error ? [] : gsc.data) ?? []) as { id: string; gsc_property?: string | null; shop_on?: boolean }[];
  const hook = (hooks.error ? null : hooks.data) as { slack_webhook?: string | null; teams_webhook?: string | null; discord_webhook?: string | null } | null;
  const autopilot = brands.some((b) => Boolean((b.profile?.autopilot as { on?: boolean } | undefined)?.on));
  const shopOff = brands.some((b) => b.profile?.businessType === "ecommerce" && !brandCols.find((c) => c.id === b.id)?.shop_on);
  return {
    competitors: Math.max(0, ...brands.map((b) => listOf(b.profile?.competitors).length)),
    searchConsole: brandCols.some((b) => Boolean(b.gsc_property)),
    reportSchedules,
    chatHook: Boolean(hook?.slack_webhook || hook?.teams_webhook || hook?.discord_webhook),
    shopOff,
    voice: ((voices.error ? [] : voices.data) ?? []).some((v) => Boolean((v as { distilled_at?: string | null }).distilled_at)),
    cms: cms > 0,
    published,
    autopilot,
    research: { keywords, domains, backlinks, gap },
    skillUses,
    mcp: mcp > 0,
    members,
    seats,
  };
}

/** The next plan up, for the upsells. */
const NEXT: Partial<Record<PlanId, PlanId>> = { foundation: "scale", scale: "agency", agency: "enterprise" };

/** Build the email for one journey step, or null when there's nothing worth sending. */
async function buildJourney(
  db: SupabaseClient,
  step: JourneyStep,
  w: Ws,
  ctx: { plan: Plan; brands: BrandRow[]; prompts: number; hasAnswers: boolean; contentPlans: number; lastSeen: Date | null },
  sig: Signals,
): Promise<((f: Footer) => Email) | null> {
  const app = appUrl();
  const brand = ctx.brands[0];
  const billing = `${app}/settings/billing`;
  const next = NEXT[ctx.plan.id] ? PLANS[NEXT[ctx.plan.id]!] : null;
  const site = brand?.domain || brand?.name || w.name;
  const competitor = brand ? (competitorSites(brand.profile?.competitors, brand.domain)[0] ?? null) : null;
  const tool = (t: ResearchTool, cost: number, keyword?: string | null) => (f: Footer) =>
    researchToolEmail({ tool: t, brand: brand?.name ?? w.name, site, competitor, keyword: keyword ?? null, taskCost: cost, app }, f);

  switch (step) {
    case "stillhere": {
      const rows = brand ? await metrics(db, brand.id, 60) : [];
      const last = [...rows].map((r) => r.day).sort().pop();
      const week = last ? weekOf(rows, last) : null;
      return (f) => stillHereEmail({ workspace: w.name, brand: brand?.name ?? null, visibility: week?.visibility ?? null, asOf: last ? new Date(`${last}T12:00:00Z`) : null, url: billing }, f);
    }
    case "lastlook":
      return (f) => lastLookEmail({ workspace: w.name, url: billing }, f);
    case "pcompetitors": {
      if (!brand) return null;
      const runs = await listRuns(db, brand.id, 7).catch(() => []);
      const look = firstLook(runs.flatMap((r) => r.chats ?? []) as Chat[], brand);
      const have = new Set(listOf(brand.profile?.competitors).map((x) => x.toLowerCase()));
      const ideas = (look?.top ?? []).map((t) => t.name).filter((n) => !have.has(n.toLowerCase()));
      return (f) => competitorsEmail({ brand: brand.name, count: sig.competitors, ideas, url: `${app}/competitors?brand=${brand.id}` }, f);
    }
    case "pplan":
      if (!brand) return null;
      return (f) => contentPlanEmail({ brand: brand.name, site, trialEnds: null, url: `${app}${CONTENT_SLUGS.plan}` }, f);
    case "psources": {
      if (!brand) return null;
      const runs = await listRuns(db, brand.id, 14).catch(() => []);
      const tally = new Map<string, number>();
      for (const c of runs.flatMap((r) => r.chats ?? []) as (Chat & { sources?: Source[] })[]) {
        for (const d of new Set((c.sources ?? []).map((x) => x.domain).filter(Boolean))) tally.set(d, (tally.get(d) ?? 0) + 1);
      }
      const sources = [...tally].sort((a, b) => b[1] - a[1]).map(([domain, n]) => ({ domain, count: n }));
      return (f) => sourcesEmail({ brand: brand.name, sources, url: `${app}/competitors?brand=${brand.id}` }, f);
    }
    case "pvoice":
      if (!brand) return null;
      return (f) => voiceEmail({ brand: brand.name, url: `${app}/settings/tone-of-voice` }, f);
    case "pdraft": {
      if (!brand) return null;
      const { data: items } = await db.from("calendar_items").select("keyword, volume, stage").eq("workspace_id", w.id).eq("status", "planned").order("volume", { ascending: false, nullsFirst: false }).limit(30);
      const rank = (x: { stage?: string | null }) => ["bofu", "mofu", "tofu"].indexOf(x.stage ?? "") + 1 || 4;
      const piece = ((items ?? []) as { keyword: string; volume: number | null; stage: string | null }[]).sort((a, b) => rank(a) - rank(b))[0] ?? null;
      return (f) => firstDraftEmail({ brand: brand.name, piece, draftsPerBrand: ctx.plan.draftsPerBrand, voice: sig.voice, url: `${app}${CONTENT_SLUGS.plan}`, voiceUrl: `${app}/settings/tone-of-voice`, trial: false }, f);
    }
    case "psearchconsole":
      if (!brand) return null;
      return (f) => searchConsoleEmail({ brand: brand.name, url: `${app}/settings/integrations` }, f);
    case "ppublish": {
      const { data: d } = await db.from("writer_drafts").select("title").eq("workspace_id", w.id).order("created_at", { ascending: false }).limit(1);
      const piece = ((d ?? []) as { title?: string | null }[])[0]?.title ?? null;
      return (f) => publishEmail({ brand: brand?.name ?? w.name, piece, url: `${app}${SITES_SLUG}` }, f);
    }
    case "preports":
      if (!brand) return null;
      return (f) => reportScheduleEmail({ brand: brand.name, url: `${app}/automations?show=reports` }, f);
    case "pskills":
      return (f) => skillsEmail({ url: `${app}/skills` }, f);
    case "pautopilot":
      return (f) => autopilotEmail({ brand: brand?.name ?? w.name, published: sig.published, url: `${app}/settings/writing` }, f);
    case "pchat":
      return (f) => chatAlertsEmail({ url: `${app}/settings/alerts` }, f);
    case "pshopping":
      if (!brand) return null;
      return (f) => shoppingEmail({ brand: brand.name, url: `${app}/ai-shopping` }, f);
    case "pmcp":
      return (f) => mcpEmail({ url: `${app}/settings/integrations` }, f);
    case "pteam":
      return (f) => teamEmail({ workspace: w.name, seats: sig.seats, url: `${app}/settings/members` }, f);
    case "rdomains":
      return tool("domains", TASK_COST.domain);
    case "rkeywords": {
      const { data: items } = await db.from("calendar_items").select("keyword").eq("workspace_id", w.id).order("volume", { ascending: false, nullsFirst: false }).limit(1);
      return tool("keywords", TASK_COST.keyword, ((items ?? []) as { keyword?: string }[])[0]?.keyword ?? null);
    }
    case "rbacklinks":
      return tool("backlinks", TASK_COST.backlinks);
    case "rgap":
      return tool("gap", TASK_COST.gap);
    case "promptsfull":
      if (!brand) return null;
      return (f) =>
        promptsFullEmail(
          { brand: brand.name, limit: ctx.plan.prompts, addPrompts: PROMPT_STEP.prompts, addPrice: PROMPT_STEP.price, next: next ? { name: next.name, price: next.price, prompts: next.prompts } : null, url: billing },
          f,
        );
    case "morebrands":
      if (!next) return null;
      return (f) => moreBrandsEmail({ brands: ctx.brands.length, next: { name: next.name, price: next.price, brands: next.brands }, url: billing }, f);
    case "whitelabel": {
      const up = ctx.plan.reports === "whitelabel" ? null : PLANS.agency;
      if (!up) return null;
      return (f) => whiteLabelEmail({ schedules: sig.reportSchedules, next: { name: up.name, price: up.price }, url: billing }, f);
    }
    case "alertsapi":
      if (!next) return null;
      return (f) => alertsApiEmail({ plan: ctx.plan.name, next: { name: next.name, price: next.price }, url: billing }, f);
    case "pwinback":
      return build(db, "winback", w, ctx);
  }
}

export async function sendNurture(db: SupabaseClient) {
  if (process.env.NURTURE_OFF?.trim() === "1") return { sent: 0, skipped: "NURTURE_OFF is set." };
  const load = (cols: string) => db.from("workspaces").select(cols).gte("created_at", start()).not("created_by", "is", null);
  let res = await load("id, name, plan, trial_ends_at, created_by, created_at, timezone");
  // Before 034_settings.sql there is no time zone. Use UTC.
  if (res.error) res = await load("id, name, plan, trial_ends_at, created_by, created_at");
  if (res.error) throw new Error(res.error.message);
  let sent = 0;
  for (const w of (res.data ?? []) as unknown as Ws[]) {
    try {
      if (await nurtureOne(db, w)) sent++;
    } catch (err) {
      console.error(`Nurture for ${w.id} failed:`, err instanceof Error ? err.message : err);
    }
  }
  return { sent };
}
