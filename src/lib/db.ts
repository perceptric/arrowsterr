// Every read and write the app makes. Row level security in Supabase decides what each person may do.
import type { Autopilot } from "./contentPicks";
import type { DocPublishMeta } from "./writerAgent";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Chat, Run } from "./chats";
import { cleanSources } from "./sources";
import { cleanMentions } from "./brandNames";
import { capFirst } from "./names";
import type { AgentResult, PlanBrief } from "./research";
import { access, cycleEnd, effectivePlan, firstChargeAt, isLifetime, limitsFor, METRICS, nextPlan, periodOf as periodFor, type Extras, type Metric, type PlanId, type Track, promptStepsOf } from "./plans";
import type { Brief, Serp } from "./briefTypes";
import type { BrandGuideline } from "./writerTypes";

export type Role = "owner" | "admin" | "editor" | "viewer";
export const ROLE_RANK: Record<Role, number> = { owner: 4, admin: 3, editor: 2, viewer: 1 };
export const atLeast = (role: Role | undefined, min: Role) => (role ? ROLE_RANK[role] >= ROLE_RANK[min] : false);

export type Workspace = { id: string; name: string; role: Role; avatar: string | null };
export type Brand = {
  id: string;
  workspace_id: string;
  url: string;
  domain: string;
  name: string;
  logo: string;
  category: string;
  prompts: string[];
  daily: boolean; // run every day on the server
  profile: Profile;
  topics: Topic[];
};

export type BusinessType = "saas" | "ecommerce" | "service" | "marketplace" | "local" | "other";
/** What the business sells and to whom, from the onboarding questions. */
/** The brand on one page: who it serves, the job it does, how, and why. Bullets. */
export type BrandCard = { who: string[]; whereTo: string[]; howTo: string[]; whySo: string[] };
/** A close competitor and how it differs from the brand. */
export type RivalCard = { name: string; domain: string; who: string; howTo: string; price: string; difference: string };
/** Where the brand sits in its category. */
export type Position = { price: "budget" | "mid" | "premium"; size: string; region: string; summary: string[] };
/** What the brand's own site says about it, in short lines. Fills in Knowledge (brandKnowledge.ts). */
export type BrandFacts = { about: string; offer: string[]; buyers: string[]; proof: string[] };
export type Profile = {
  facts?: BrandFacts;
  card?: BrandCard;
  competitors?: RivalCard[];
  position?: Position;
  products?: string;
  customers?: string;
  features?: string;
  businessType?: BusinessType;
  country?: string;
  columns?: SheetColumn[]; // custom columns in the Content calendar
  planBrief?: PlanBrief; // last answers to the content plan questionnaire
  bank?: BankRow[]; // ideas typed into the Topic Bank, not on the calendar yet
  knowledge?: string; // product facts the writing agent may use: pricing, features, customers, proof
  autopilot?: Autopilot; // the Writer's daily writing (contentPicks.ts)
};
/** One idea in the Topic Bank. */
export type BankRow = {
  enriched?: boolean; // true once Google data was fetched for this row
  id: string;
  keyword: string;
  stage: "bofu" | "mofu" | "tofu" | null;
  volume: number | null;
  kd: number | null;
  intent: string | null;
  notes: string | null;
  source: string;
  added: string;
  // From a content plan: the page job, its theme and the existing page to improve.
  action?: "new" | "update";
  theme?: string | null;
  cpc?: number | null;
  url?: string | null;
  rank?: number | null;
  others?: string[];
};
export type SheetColumn = { id: string; name: string; type: "text" | "number" | "date" };
/** A buying category the brand wants to win, and the prompts that track it. */
export type Topic = { name: string; prompts: string[] };

/** A brand's topics, each with a capital first letter. Prompts saved before topics existed show under "Other prompts". */
export function topicsOf(b: Pick<Brand, "topics" | "prompts">): Topic[] {
  const topics = (b.topics ?? []).filter((t) => t?.name).map((t) => ({ ...t, name: capFirst(t.name) }));
  const inTopic = new Set(topics.flatMap((t) => t.prompts));
  const loose = b.prompts.filter((p) => !inTopic.has(p));
  return loose.length ? [...topics, { name: "Other prompts", prompts: loose }] : topics;
}
/** Every prompt in a set of topics, once each. */
export const flatPrompts = (topics: Topic[]) => [...new Set(topics.flatMap((t) => t.prompts.map((p) => p.trim()).filter(Boolean)))];
export type SavedRun = Run & { id: string };
export type Member = { user_id: string; email: string | null; role: Role };
export type Invite = { id: string; email: string; role: Role; token: string; created_at: string };

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export async function listWorkspaces(sb: SupabaseClient, userId: string): Promise<Workspace[]> {
  const rows = check(
    await sb.from("workspace_members").select("role, workspaces(id, name, avatar)").eq("user_id", userId),
  ) as unknown as { role: Role; workspaces: { id: string; name: string; avatar: string | null } | null }[];
  return rows
    .filter((r) => r.workspaces)
    .map((r) => ({ id: r.workspaces!.id, name: r.workspaces!.name, avatar: r.workspaces!.avatar ?? null, role: r.role }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createWorkspace(sb: SupabaseClient, name: string): Promise<string> {
  return check(await sb.rpc("create_workspace", { p_name: name })) as string;
}

/** Count someone new for the creator whose link they used (docs/creators.md). A failure never gets in the way of signing up. */
export async function claimReferral(sb: SupabaseClient, ws: string, via: string | null) {
  const { error } = await sb.rpc("claim_referral", { p_ws: ws, p_via: via });
  if (error) console.error("Referral wasn't saved:", error.message);
}

/** Set the workspace picture. Null goes back to the first brand's logo. */
export async function setWorkspaceAvatar(sb: SupabaseClient, id: string, avatar: string | null) {
  check(await sb.from("workspaces").update({ avatar }).eq("id", id));
}

export async function renameWorkspace(sb: SupabaseClient, id: string, name: string) {
  check(await sb.from("workspaces").update({ name }).eq("id", id));
}

/** What the AI should know about the business and how it should write. */
export type AiSettings = {
  about?: string;
  audience?: string;
  voice?: string;
  avoid?: string;
  /** The visual agent adds the screenshots, charts and diagrams (docs/draft-visuals-design.md). Off until set. */
  visualAgent?: boolean;
};
export type WorkspaceSettings = { timezone: string | null; ai_settings: AiSettings; allowed_domain: string | null; join_role: "viewer" | "editor" };

/** The workspace's settings page values. Null until supabase/034_settings.sql has been run. */
export async function getWorkspaceSettings(sb: SupabaseClient, id: string): Promise<WorkspaceSettings | null> {
  const { data, error } = await sb.from("workspaces").select("timezone, ai_settings, allowed_domain, join_role").eq("id", id).maybeSingle();
  // Any other error is thrown, so it's never taken for the update that hasn't run.
  if (error && !/timezone|ai_settings|allowed_domain|join_role/.test(error.message)) throw new Error(error.message);
  if (error || !data) return null;
  return { ...(data as WorkspaceSettings), ai_settings: (data.ai_settings ?? {}) as AiSettings };
}

export async function saveWorkspaceSettings(sb: SupabaseClient, id: string, patch: Partial<WorkspaceSettings>) {
  check(await sb.from("workspaces").update(patch).eq("id", id));
}

/** Join every workspace that lets people with this email domain in. Returns the first one joined. */
export async function joinByDomain(sb: SupabaseClient): Promise<string | null> {
  const { data, error } = await sb.rpc("join_by_domain");
  return error ? null : ((data as string | null) ?? null);
}

export type UserProfile = { full_name: string | null; avatar: string | null };

export async function getProfile(sb: SupabaseClient, userId: string): Promise<UserProfile | null> {
  const { data, error } = await sb.from("profiles").select("full_name, avatar").eq("id", userId).maybeSingle();
  if (error && !/profiles/.test(error.message)) throw new Error(error.message);
  if (error) return null;
  return (data as UserProfile | null) ?? { full_name: null, avatar: null };
}

export async function saveProfile(sb: SupabaseClient, userId: string, patch: Partial<UserProfile>) {
  check(await sb.from("profiles").upsert({ id: userId, ...patch, updated_at: new Date().toISOString() }));
}

export async function acceptInvite(sb: SupabaseClient, token: string): Promise<string> {
  return check(await sb.rpc("accept_invite", { p_token: token })) as string;
}

const BRAND_COLS = "id, workspace_id, url, domain, name, logo, category, prompts, daily, profile, topics";

export async function listBrands(sb: SupabaseClient, workspaceId: string): Promise<Brand[]> {
  return check(
    await sb.from("brands").select(BRAND_COLS).eq("workspace_id", workspaceId).order("created_at"),
  ) as Brand[];
}

/** A new brand. external_id and created_by_key are for the partner API, and only the server can set them (098_partner.sql). */
export async function addBrand(
  sb: SupabaseClient,
  b: Omit<Brand, "id" | "daily" | "profile" | "topics"> & Partial<Pick<Brand, "profile" | "topics">> & { external_id?: string; created_by_key?: string },
): Promise<Brand> {
  return check(await sb.from("brands").insert(b).select(BRAND_COLS).single()) as Brand;
}

export async function saveBrand(sb: SupabaseClient, b: Brand) {
  check(await sb.from("brands").update({ name: b.name, prompts: b.prompts, category: b.category, logo: b.logo, daily: b.daily, profile: b.profile, topics: b.topics }).eq("id", b.id));
}

export async function deleteBrand(sb: SupabaseClient, id: string) {
  check(await sb.from("brands").delete().eq("id", id));
}

/** Runs from the last `days` days, oldest first. */
export async function listRuns(sb: SupabaseClient, brandId: string, days = 180): Promise<SavedRun[]> {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const [runs, own] = await Promise.all([
    sb.from("runs").select("id, at, engines, chats").eq("brand_id", brandId).gte("at", since).order("at").then(check) as Promise<SavedRun[]>,
    sb.from("brands").select("name").eq("id", brandId).maybeSingle().then((r) => (r.data?.name as string | undefined) ?? ""),
  ]);
  // Older runs saved image and asset links, redirects and tracking params as sources, and questions or steps from an
  // answer's lists as brands. Tidy both here.
  return runs.map((r) => ({ ...r, chats: (r.chats ?? []).map((c) => ({ ...c, sources: cleanSources(c.sources ?? []), brands: cleanMentions(c.brands ?? [], [own]) })) }));
}

/** Saved chats drop the long answer text to keep rows small. */
const slim = (chats: Chat[]) => chats.map((c) => ({ ...c, answered: c.answered ?? Boolean(c.text), text: "" }));

export async function startRun(sb: SupabaseClient, workspaceId: string, brandId: string, userId: string, run: Run): Promise<string> {
  const row = check(
    await sb
      .from("runs")
      .insert({ workspace_id: workspaceId, brand_id: brandId, created_by: userId, at: run.at, engines: run.engines, chats: [] })
      .select("id")
      .single(),
  ) as { id: string };
  return row.id;
}

export async function saveRunChats(sb: SupabaseClient, runId: string, chats: Chat[]) {
  check(await sb.from("runs").update({ chats: slim(chats) }).eq("id", runId));
}

export type Answer = { engine: string; prompt: string; text: string; at: string };

/** Rows for the answers table: every chat that has text. */
export const answerRows = (chats: Chat[], ctx: { workspace_id: string; brand_id: string; run_id: string | null; at: string }) =>
  chats.filter((c) => c.text && !c.error).map((c) => ({ ...ctx, engine: c.engine, prompt: c.prompt, text: c.text }));

/** Save full answers. Skipped when the answers table is missing, so a run never fails over it. */
export async function saveAnswers(sb: SupabaseClient, rows: ReturnType<typeof answerRows>) {
  if (!rows.length) return;
  const { error } = await sb.from("answers").insert(rows);
  if (error) console.warn("Answers not saved:", error.message);
}

/** The latest full answer from each model for one prompt. Empty when none are saved. */
export async function latestAnswers(sb: SupabaseClient, brandId: string, prompt: string): Promise<Answer[]> {
  const { data, error } = await sb.from("answers").select("engine, prompt, text, at").eq("brand_id", brandId).eq("prompt", prompt).order("at", { ascending: false }).limit(40);
  if (error) return [];
  const seen = new Set<string>();
  return (data as Answer[]).filter((a) => !seen.has(a.engine) && seen.add(a.engine));
}

/** The latest full answer from each model for each of these prompts. Empty when none are saved. */
export async function latestAnswersFor(sb: SupabaseClient, brandId: string, prompts: string[], since?: string): Promise<Answer[]> {
  if (!prompts.length) return [];
  let q = sb.from("answers").select("engine, prompt, text, at").eq("brand_id", brandId).in("prompt", prompts);
  if (since) q = q.gte("at", since);
  const { data, error } = await q.order("at", { ascending: false }).limit(1000);
  if (error) return [];
  return data as Answer[];
}

export async function listMembers(sb: SupabaseClient, workspaceId: string): Promise<Member[]> {
  return check(await sb.from("workspace_members").select("user_id, email, role").eq("workspace_id", workspaceId).order("created_at")) as Member[];
}

export async function setMemberRole(sb: SupabaseClient, workspaceId: string, userId: string, role: Role) {
  check(await sb.from("workspace_members").update({ role }).eq("workspace_id", workspaceId).eq("user_id", userId));
}

export async function removeMember(sb: SupabaseClient, workspaceId: string, userId: string) {
  check(await sb.from("workspace_members").delete().eq("workspace_id", workspaceId).eq("user_id", userId));
}

export async function listInvites(sb: SupabaseClient, workspaceId: string): Promise<Invite[]> {
  return check(
    await sb.from("workspace_invites").select("id, email, role, token, created_at").eq("workspace_id", workspaceId).is("accepted_at", null).order("created_at"),
  ) as Invite[];
}

export async function createInvite(sb: SupabaseClient, workspaceId: string, userId: string, email: string, role: Role): Promise<Invite> {
  return check(
    await sb
      .from("workspace_invites")
      .insert({ workspace_id: workspaceId, email: email.trim().toLowerCase(), role, invited_by: userId })
      .select("id, email, role, token, created_at")
      .single(),
  ) as Invite;
}

export async function revokeInvite(sb: SupabaseClient, id: string) {
  check(await sb.from("workspace_invites").delete().eq("id", id));
}

export type Usage = {
  brands: number;
  brandLimit: number;
  prompts: number;
  promptLimit: number;
  answersToday: number;
  answerLimit: number;
};

/** Limits and what this workspace has used. AI answers reset each day at midnight UTC. */
export async function getUsage(sb: SupabaseClient, workspaceId: string): Promise<Usage> {
  const today = new Date().toISOString().slice(0, 10);
  const [ws, brands, usage] = await Promise.all([
    sb.from("workspaces").select("brand_limit, prompt_limit, daily_answer_limit").eq("id", workspaceId).single(),
    sb.from("brands").select("prompts").eq("workspace_id", workspaceId),
    sb.from("usage").select("answers").eq("workspace_id", workspaceId).eq("day", today).maybeSingle(),
  ]);
  const w = check(ws) as { brand_limit: number; prompt_limit: number; daily_answer_limit: number };
  const b = check(brands) as { prompts: string[] }[];
  const u = check(usage) as { answers: number } | null;
  return {
    brands: b.length,
    brandLimit: w.brand_limit,
    prompts: b.reduce((n, x) => n + x.prompts.length, 0),
    promptLimit: w.prompt_limit,
    answersToday: u?.answers ?? 0,
    answerLimit: w.daily_answer_limit,
  };
}

/** The workspace's plan and how much of each allowance it used. Null before 015_billing.sql. */
export async function getPlanUsage(sb: SupabaseClient, workspaceId: string) {
  const { data, error } = await sb.from("workspaces").select("*").eq("id", workspaceId).maybeSingle();
  if (error) throw error;
  if (!data?.plan) return null;
  const w = data as {
    plan: PlanId;
    plan_status: string;
    trial_ends_at: string | null;
    period_end: string | null;
    extras: Extras;
    billing_anchor?: string | null;
    billing_interval?: "month" | "year" | null;
    cancel_at?: string | null;
    stripe_customer_id?: string | null;
    task_credits?: number;
  };
  const now = effectivePlan(w.plan, w.plan_status, w.trial_ends_at);
  const anchor = w.billing_anchor ?? null;
  const periodOf = (m: Metric) => periodFor(m, new Date(), anchor);
  const limits = limitsFor(now.plan, now.plan === w.plan ? (w.extras ?? {}) : {});
  const metrics = Object.keys(METRICS) as Metric[];
  const { data: rows } = await sb.from("usage_counters").select("metric, period, used").eq("workspace_id", workspaceId).in("period", [...new Set(metrics.map((m) => periodOf(m)))]);
  const used = (m: Metric) => ((rows ?? []) as { metric: string; period: string; used: number }[]).find((r) => r.metric === m && r.period === periodOf(m))?.used ?? 0;
  // Monthly allowances reset on the billing date, or on the 1st when there is none.
  const today = new Date();
  const resetsAt = (anchor ? cycleEnd(new Date(anchor), today) : new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1))).toISOString();
  const trialLeft = now.plan === "trial" && w.trial_ends_at ? Math.max(0, Math.ceil((Date.parse(w.trial_ends_at) - Date.now()) / 864e5)) : null;
  // Picking a plan now, or the one picked during the trial, is first charged on this day. Null: no free days left.
  const firstCharge = now.plan === "trial" ? firstChargeAt(now.plan, w.trial_ends_at) : w.trial_ends_at && now.status === "active" && Date.parse(w.trial_ends_at) > Date.now() ? new Date(w.trial_ends_at) : null;
  return {
    plan: now.plan,
    // Bought once on AppSumo, and still on: no monthly price, renewal or plan cards.
    lifetime: isLifetime(now.plan) && now.status !== "read_only",
    firstCharge: firstCharge?.toISOString() ?? null,
    credits: Number(w.task_credits ?? 0),
    track: (w.extras?.track ?? null) as Track | null,
    trackAt: (w.extras?.trackAt ?? null) as string | null,
    taskSteps: Math.max(0, Math.floor(Number(w.extras?.tasks ?? 0))),
    promptSteps: promptStepsOf(w.extras ?? {}),
    v5: w.extras?.limitsFrom === "v5",
    // On an older price (v5 to v9): any pick on a card moves the workspace to today's prices.
    older: Boolean(w.extras?.limitsFrom),
    open: access(now.plan, w.extras?.track),
    name: limits.name,
    status: now.status,
    trialLeft,
    resetsAt,
    periodEnd: w.period_end,
    interval: w.billing_interval ?? null,
    cancelAt: w.cancel_at ?? null,
    customer: Boolean(w.stripe_customer_id),
    limits,
    boost: nextPlan(now.plan),
    allowances: metrics.map((m) => ({ metric: m, label: METRICS[m].label, period: METRICS[m].period, used: used(m), limit: METRICS[m].limit(limits) })),
  };
}
export type PlanUsage = NonNullable<Awaited<ReturnType<typeof getPlanUsage>>>;

// ─────────────── research ───────────────

export type Site = { id: string; workspace_id: string; brand_id: string | null; domain: string; name: string; profile: Profile };
const SITE_COLS = "id, workspace_id, brand_id, domain, name, profile";

/**
 * The research website for a brand. Every brand has exactly one, made on first use,
 * and it always follows the brand's business answers. Two brands with the same website each have their own.
 */
export async function siteForBrand(sb: SupabaseClient, brand: Brand, canEdit: boolean): Promise<Site | null> {
  const sites = () => sb.from("sites").select(SITE_COLS).eq("workspace_id", brand.workspace_id);
  const find = async () => check(await sites().eq("brand_id", brand.id).maybeSingle()) as Site | null;
  // One made before websites had brands goes to the brand with its address.
  let site = (await find()) ?? (check(await sites().is("brand_id", null).eq("domain", brand.domain).limit(1).maybeSingle()) as Site | null);
  if (!site && canEdit) {
    const made = await sb.from("sites").insert({ workspace_id: brand.workspace_id, brand_id: brand.id, domain: brand.domain, name: brand.name, profile: brand.profile ?? {} });
    // Made in another tab at the same moment: that one is it.
    if (made.error?.code !== "23505") check(made);
    site = await find();
  }
  if (!site) return null;
  // The brand's answers win, but settings that only live on the website (calendar columns, plan answers, Topic Bank, Autopilot) are kept.
  const { columns, planBrief, bank, autopilot } = site.profile ?? {};
  const profile: Profile = { ...(brand.profile ?? {}), ...(columns ? { columns } : {}), ...(planBrief ? { planBrief } : {}), ...(bank ? { bank } : {}), ...(autopilot ? { autopilot } : {}) };
  if (canEdit && (site.brand_id !== brand.id || JSON.stringify(site.profile) !== JSON.stringify(profile) || site.name !== brand.name)) {
    check(await sb.from("sites").update({ brand_id: brand.id, profile, name: brand.name }).eq("id", site.id));
    site = { ...site, brand_id: brand.id, profile, name: brand.name };
  }
  return site;
}

export async function saveSite(sb: SupabaseClient, s: Site) {
  check(await sb.from("sites").update({ name: s.name, profile: s.profile }).eq("id", s.id));
}

export type CalendarStatus = "planned" | "brief" | "writing" | "review" | "published";
export type CalendarItem = {
  id: string;
  site_id: string;
  keyword: string;
  secondary: string[];
  stage: "bofu" | "mofu" | "tofu" | null;
  theme: string | null;
  volume: number | null;
  difficulty: number | null;
  intent: string | null;
  cpc: number | null;
  status: CalendarStatus;
  due_date: string | null;
  owner: string | null;
  url: string | null;
  notes: string | null;
  source: string | null;
  created_at: string;
  action: "new" | "update";
  current_url: string | null;
  current_rank: number | null;
  brief_status: "running" | "done" | "failed" | null;
  brief_error: string | null;
  brief_at: string | null;
  extra?: Record<string, string | number | null>; // values for custom columns
  /** From the plan's clusters (082_opportunities.sql). Missing before that migration. */
  cluster_id?: string | null;
  cluster_role?: "pillar" | "page" | null;
  score?: number | null;
  level?: "high" | "medium" | "low" | null;
  reason?: string | null;
  reason_engine?: string | null;
};
export type NewCalendarItem = Omit<
  CalendarItem,
  "id" | "status" | "due_date" | "owner" | "url" | "notes" | "created_at" | "action" | "current_url" | "current_rank" | "brief_status" | "brief_error" | "brief_at" | "extra"
> &
  Partial<Pick<CalendarItem, "status" | "action" | "current_url" | "current_rank" | "notes" | "due_date" | "extra">>;
export const CAL_COLS =
  "id, site_id, keyword, secondary, stage, theme, volume, difficulty, intent, cpc, status, due_date, owner, url, notes, source, created_at, action, current_url, current_rank, brief_status, brief_error, brief_at";

const CLUSTER_COLS = "cluster_id, cluster_role, score, level, reason, reason_engine";

export async function listCalendar(sb: SupabaseClient, siteId: string): Promise<CalendarItem[]> {
  // With the cluster columns when 082_opportunities.sql has run; without them before.
  const full = await sb.from("calendar_items").select(`${CAL_COLS}, extra, ${CLUSTER_COLS}`).eq("site_id", siteId).order("created_at");
  if (!full.error) return (full.data ?? []) as unknown as CalendarItem[];
  const res = await sb.from("calendar_items").select(`${CAL_COLS}, extra`).eq("site_id", siteId).order("created_at");
  // Before 013_calendar_columns.sql the extra column is missing. Load without it.
  if (res.error && /extra/.test(res.error.message)) return check(await sb.from("calendar_items").select(CAL_COLS).eq("site_id", siteId).order("created_at")) as CalendarItem[];
  return check(res) as CalendarItem[];
}

/** Add pages to the calendar. A keyword already on it is skipped. Returns how many were new. */
export async function addCalendarItems(sb: SupabaseClient, workspaceId: string, items: NewCalendarItem[]): Promise<number> {
  if (!items.length) return 0;
  const rows = check(
    await sb
      .from("calendar_items")
      .upsert(
        items.map((i) => ({ ...i, workspace_id: workspaceId })),
        { onConflict: "site_id,keyword", ignoreDuplicates: true },
      )
      .select("id"),
  ) as { id: string }[];
  return rows.length;
}

/** The brief for one calendar item, with its status. Loaded only when the item is opened. */
/** The SERP analysis saved on a Content Plan piece, or null before one is run. */
export async function getSerp(sb: SupabaseClient, id: string): Promise<{ serp: Serp | null; serp_at: string | null; missing?: boolean }> {
  const { data, error } = await sb.from("calendar_items").select("serp, serp_at").eq("id", id).single();
  if (error) return { serp: null, serp_at: null, missing: /serp/.test(error.message) };
  return data as { serp: Serp | null; serp_at: string | null };
}

export async function getBrief(sb: SupabaseClient, id: string) {
  type Row = { keyword?: string; secondary?: string[]; brief: Brief | null; brief_status: CalendarItem["brief_status"]; brief_error: string | null; brief_at: string | null; brief_started_at?: string | null };
  const cols = "keyword, secondary, brief, brief_status, brief_error, brief_at";
  const res = await sb.from("calendar_items").select(`${cols}, brief_started_at`).eq("id", id).single();
  // Before supabase/029_brief_started.sql there is no start time. Read without it.
  if (res.error && /brief_started_at/.test(res.error.message)) return check(await sb.from("calendar_items").select(cols).eq("id", id).single()) as Row;
  return check(res) as Row;
}

export async function updateCalendarItem(sb: SupabaseClient, id: string, patch: Partial<CalendarItem>) {
  check(await sb.from("calendar_items").update(patch).eq("id", id));
}

export async function deleteCalendarItems(sb: SupabaseClient, ids: string[]) {
  check(await sb.from("calendar_items").delete().in("id", ids));
}

/** Put deleted items back exactly as they were, for Undo. Their written drafts stay unlinked. */
export async function restoreCalendarItems(sb: SupabaseClient, items: CalendarItem[]) {
  check(await sb.from("calendar_items").upsert(items));
}

/** A content plan run. The full result is large, so lists only carry whether it was copied into the Topic Bank. */
export type KeywordRun = { id: string; status: "running" | "done" | "failed"; step: string; error: string | null; banked: boolean | null; created_at: string; finished_at: string | null };

export async function listKeywordRuns(sb: SupabaseClient, siteId: string): Promise<KeywordRun[]> {
  return check(
    await sb.from("keyword_runs").select("id, status, step, error, banked:result->banked, created_at, finished_at").eq("site_id", siteId).order("created_at", { ascending: false }).limit(5),
  ) as KeywordRun[];
}

/** One plan's full result, fetched only when it is needed. */
export async function keywordRunResult(sb: SupabaseClient, id: string): Promise<AgentResult> {
  return (check(await sb.from("keyword_runs").select("result").eq("id", id).single()) as { result: AgentResult }).result;
}

export async function saveKeywordRunResult(sb: SupabaseClient, id: string, result: AgentResult) {
  check(await sb.from("keyword_runs").update({ result }).eq("id", id));
}

// ─────────────── writer ───────────────

export type DocMeta = { id: string; site_id: string; calendar_item_id: string | null; title: string; words: number; updated_at: string };
export type Doc = DocMeta & { content: Record<string, unknown> };
const DOC_META = "id, site_id, calendar_item_id, title, words, updated_at";

export async function listDocs(sb: SupabaseClient, siteId: string): Promise<DocMeta[]> {
  return check(await sb.from("docs").select(DOC_META).eq("site_id", siteId).order("updated_at", { ascending: false })) as DocMeta[];
}

export async function getDoc(sb: SupabaseClient, id: string): Promise<Doc> {
  return check(await sb.from("docs").select(`${DOC_META}, content`).eq("id", id).single()) as Doc;
}

/** A new draft. A calendar item has at most one draft: if it exists already, that one comes back. */
export async function createDoc(sb: SupabaseClient, d: { workspace_id: string; site_id: string; calendar_item_id?: string | null; title: string; content: Record<string, unknown> }): Promise<Doc> {
  if (d.calendar_item_id) {
    const { data } = await sb.from("docs").select(`${DOC_META}, content`).eq("calendar_item_id", d.calendar_item_id).maybeSingle();
    if (data) return data as Doc;
  }
  return check(await sb.from("docs").insert(d).select(`${DOC_META}, content`).single()) as Doc;
}

/** Saves a draft. Returns the updated_at it wrote. */
export async function saveDoc(sb: SupabaseClient, id: string, d: { title: string; content: Record<string, unknown>; words: number }): Promise<string> {
  const at = new Date().toISOString();
  check(await sb.from("docs").update({ ...d, updated_at: at }).eq("id", id));
  return at;
}

/**
 * Saves a draft only if no one saved it since `since` (its updated_at as last read or written), so an old copy never
 * writes over a newer one, such as the visual agent's (visuals/server.ts). Returns the new updated_at, or null when
 * someone did save it in between.
 */
export async function saveDocIf(sb: SupabaseClient, id: string, d: { title: string; content: Record<string, unknown>; words: number }, since: string): Promise<string | null> {
  const at = new Date().toISOString();
  const rows = check(await sb.from("docs").update({ ...d, updated_at: at }).eq("id", id).eq("updated_at", since).select("id")) as { id: string }[] | null;
  return rows?.length ? at : null;
}

/** Publishing details of a draft. Empty before supabase/021_doc_meta.sql runs. */
export async function getDocMeta(sb: SupabaseClient, id: string): Promise<DocPublishMeta> {
  const { data, error } = await sb.from("docs").select("meta").eq("id", id).maybeSingle();
  return error ? {} : ((data?.meta as DocPublishMeta | null) ?? {});
}

export async function saveDocMeta(sb: SupabaseClient, id: string, meta: DocPublishMeta) {
  const { error } = await sb.from("docs").update({ meta }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deleteDoc(sb: SupabaseClient, id: string) {
  check(await sb.from("docs").delete().eq("id", id));
}

export async function getGuideline(sb: SupabaseClient, siteId: string): Promise<BrandGuideline | null> {
  const row = check(await sb.from("sites").select("guideline").eq("id", siteId).single()) as { guideline: BrandGuideline | null };
  return row.guideline;
}

/** The plan's clusters for a site, by id: their names for the Cluster column. Empty before 082_opportunities.sql. */
export async function clusterNames(sb: SupabaseClient, siteId: string): Promise<Map<string, string>> {
  const res = await sb.from("content_clusters").select("id, name").eq("site_id", siteId).is("archived_at", null);
  if (res.error) return new Map();
  return new Map(((res.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
}
