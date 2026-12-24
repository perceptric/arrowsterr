import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CONTENT_SLUGS } from "./contentRoutes";
import { listRuns } from "./db";
import { appUrl } from "./emailKit";
import { entitlement } from "./entitlements";
import { bestWeekEmail, firstLiveEmail, firstNamedEmail, monthlyEmail, passedEmail, teammateDay3Email, teammateWelcomeEmail, whatsNewEmail } from "./journeyEmails";
import { bestWeek, firstNamedWin, monthShares, passedCompetitor } from "./milestones";
import { emailMembers, namesOf } from "./notify";
import { untriedInTrial, RESEARCH_ACTIONS } from "./nurturePlan";
import { isPartnerBrand } from "./partnerBrand";
import type { PlanId } from "./plans";
import type { Metric } from "./visibility";
import { freshNews, WHATS_NEW } from "./whatsNew";

// The emails that aren't one-a-day nudges (docs/email-flows-plan.md, sections 3.4, 3.5, 3.8 and 3.9):
//   milestones  an AI named a brand for the first time, a brand passed a competitor, a brand's best week, the first
//               piece published. At most one a day per workspace, each kind at most once a month per brand.
//   monthly     the recap, on the first weekday of the month, to paying workspaces.
//   teammates   two emails for someone who accepted an invite: the day they join and three days later (under tips).
//   updates     what's new, from src/lib/whatsNew.ts, at most once a month.
// Each goes to the members who keep its kind on (Settings, then Notifications), between 9:00 and 18:00 local time.
// Claimed in email_log first, so two runs at once never send twice. Runs with the hourly nudges.

const DAY = 864e5;
const PAYING = new Set<PlanId>(["foundation", "scale", "agency", "enterprise", "thrive", "legacy"]);
const app = () => appUrl();

type Ws = { id: string; name: string; plan: PlanId; timezone?: string | null };
type BrandRow = { id: string; name: string; created_by_key?: string | null };

function local(tz: string | null | undefined) {
  const at = (zone: string) =>
    Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", hour: "numeric", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" })
        .formatToParts(new Date())
        .map((p) => [p.type, p.value]),
    );
  let p;
  try {
    p = at(tz || "UTC");
  } catch {
    p = at("UTC");
  }
  return { hour: Number(p.hour), weekday: p.weekday as string, date: `${p.year}-${p.month}-${p.day}` };
}

async function claim(db: SupabaseClient, ws: string, kind: string, period: string) {
  const { error } = await db.from("email_log").insert({ workspace_id: ws, kind, period });
  return !error;
}
const unclaim = (db: SupabaseClient, ws: string, kind: string, period: string) => db.from("email_log").delete().eq("workspace_id", ws).eq("kind", kind).eq("period", period);

/** Claim, send, and give the claim back when nothing went out. */
async function once(db: SupabaseClient, ws: string, kind: string, period: string, send: () => Promise<number>) {
  if (!(await claim(db, ws, kind, period))) return false;
  const n = await send().catch((e) => {
    console.error(`Email ${kind} failed:`, e instanceof Error ? e.message : e);
    return 0;
  });
  if (n) return true;
  await unclaim(db, ws, kind, period);
  return false;
}

async function metrics(db: SupabaseClient, brandId: string, days: number) {
  const since = new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
  const { data } = await db.from("daily_metrics").select("day, engine, named, is_you, answers, mentions").eq("brand_id", brandId).gte("day", since);
  return (data ?? []) as Metric[];
}

/** Milestones for one workspace. Stops at the first one sent, so nobody gets two good-news emails in a day. */
async function milestones(db: SupabaseClient, w: Ws, brands: BrandRow[], today: string) {
  const month = today.slice(0, 7);
  for (const b of brands) {
    const url = `${app()}/prompts?brand=${b.id}`;
    const runs = await listRuns(db, b.id, 30).catch(() => []);
    const win = firstNamedWin(runs, b.name, Date.now() - 2 * DAY);
    if (win && (await once(db, w.id, `ms:first:${b.id}`, month, () => emailMembers(db, w.id, "milestones", (f) => firstNamedEmail({ brand: b.name, ...win, url }, f))))) return true;
    const rows = await metrics(db, b.id, 120);
    const passed = passedCompetitor(rows, today);
    if (passed && (await once(db, w.id, `ms:passed:${b.id}:${passed.competitor.toLowerCase()}`, "once", () => emailMembers(db, w.id, "milestones", (f) => passedEmail({ brand: b.name, ...passed, url }, f)))))
      return true;
    const best = bestWeek(rows, today);
    if (best && (await once(db, w.id, `ms:best:${b.id}`, month, () => emailMembers(db, w.id, "milestones", (f) => bestWeekEmail({ brand: b.name, ...best, url }, f))))) return true;
  }
  // The first piece published through Arrowsterr, in the last week.
  const { data: first } = await db.from("calendar_items").select("keyword, published_at, url").eq("workspace_id", w.id).not("published_at", "is", null).order("published_at").limit(1);
  const row = ((first ?? []) as { keyword?: string; published_at: string; url?: string | null }[])[0];
  if (row && Date.now() - Date.parse(row.published_at) < 7 * DAY) {
    const title = row.keyword || "Your first piece";
    return once(db, w.id, "ms:live", "once", () => emailMembers(db, w.id, "milestones", (f) => firstLiveEmail({ brand: brands[0]?.name ?? w.name, title, pageUrl: row.url ?? null, url: `${app()}${CONTENT_SLUGS.plan}` }, f)));
  }
  return false;
}

/** The monthly recap: last month's visibility for each brand, what Arrowsterr did, and one thing to try. */
async function monthly(db: SupabaseClient, w: Ws, brands: BrandRow[], today: string) {
  const end = `${today.slice(0, 7)}-01`;
  const startD = new Date(Date.parse(`${end}T00:00:00Z`));
  startD.setUTCMonth(startD.getUTCMonth() - 1);
  const start = startD.toISOString().slice(0, 10);
  const prevD = new Date(startD);
  prevD.setUTCMonth(prevD.getUTCMonth() - 1);
  const prev = prevD.toISOString().slice(0, 10);
  const monthName = startD.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });

  const list: { name: string; visibility: number; change: number | null }[] = [];
  let answers = 0;
  for (const b of brands) {
    const rows = await metrics(db, b.id, 70);
    const m = monthShares(rows, start, end);
    if (!m) continue;
    const before = monthShares(rows, prev, start);
    list.push({ name: b.name, visibility: m.visibility, change: before ? m.visibility - before.visibility : null });
    answers += m.answers;
  }
  if (!list.length) return false;
  const head = (table: string) => db.from(table).select("*", { count: "exact", head: true }).eq("workspace_id", w.id);
  const [{ count: drafts }, { count: published }, { count: zippieChats }, { count: contentPlans }, { count: research }, { count: allDrafts }] = await Promise.all([
    head("writer_drafts").gte("created_at", start).lt("created_at", end),
    head("calendar_items").gte("published_at", start).lt("published_at", end),
    head("ask_threads"),
    head("keyword_runs").neq("status", "failed"),
    head("cost_ledger").in("action", RESEARCH_ACTIONS),
    head("writer_drafts"),
  ]);
  const tip = untriedInTrial({ zippieChats: zippieChats ?? 0, contentPlans: contentPlans ?? 0, research: research ?? 0, drafts: allDrafts ?? 0 }, app())[0] ?? null;
  return once(db, w.id, "monthly", end.slice(0, 7), () =>
    emailMembers(db, w.id, "monthly", (f) =>
      monthlyEmail({ workspace: w.name, month: monthName, brands: list, did: { answers, drafts: drafts ?? 0, published: published ?? 0, tasks: 0 }, tip, url: `${app()}/prompts` }, f),
    ),
  );
}

/** Teammates who accepted an invite in the last week: a welcome the day they join, and a second note three days on. */
async function teammates(db: SupabaseClient, w: Ws, brands: BrandRow[]) {
  const since = new Date(Date.now() - 7 * DAY).toISOString();
  const { data } = await db.from("workspace_invites").select("email, role, invited_by, accepted_at").eq("workspace_id", w.id).not("accepted_at", "is", null).gte("accepted_at", since);
  const invites = (data ?? []) as { email: string; role: "admin" | "editor" | "viewer"; invited_by: string | null; accepted_at: string }[];
  let sent = false;
  for (const inv of invites) {
    const { data: m } = await db.from("workspace_members").select("user_id, role").eq("workspace_id", w.id).ilike("email", inv.email).maybeSingle();
    const member = m as { user_id: string; role: "owner" | "admin" | "editor" | "viewer" } | null;
    if (!member) continue;
    const role = member.role === "owner" ? "admin" : member.role;
    const age = (Date.now() - Date.parse(inv.accepted_at)) / DAY;
    if (age < 3) {
      const inviter = inv.invited_by ? ((await namesOf(db, [inv.invited_by]).catch(() => new Map<string, string>())).get(inv.invited_by) ?? null) : null;
      const list: { name: string; visibility: number | null }[] = [];
      for (const b of brands.slice(0, 5)) {
        const rows = await metrics(db, b.id, 8);
        const today = new Date().toISOString().slice(0, 10);
        const m7 = monthShares(rows, new Date(Date.now() - 7 * DAY).toISOString().slice(0, 10), today);
        list.push({ name: b.name, visibility: m7?.visibility ?? null });
      }
      if (await once(db, w.id, "team0", member.user_id, () => emailMembers(db, w.id, "tips", (f) => teammateWelcomeEmail({ workspace: w.name, role, inviter, brands: list, url: `${app()}/home` }, f), [member.user_id])))
        sent = true;
    } else if (age < 6) {
      const url = role === "viewer" ? `${app()}/home` : `${app()}/content-plan`;
      if (await once(db, w.id, "team3", member.user_id, () => emailMembers(db, w.id, "tips", (f) => teammateDay3Email({ workspace: w.name, role, url }, f), [member.user_id]))) sent = true;
    }
  }
  return sent;
}

/** What's new: the entries shipped in the last 30 days this workspace hasn't had, at most once a month. */
async function updates(db: SupabaseClient, w: Ws, today: string) {
  if (!WHATS_NEW.length) return false;
  const { data } = await db.from("email_log").select("kind, period, sent_at").eq("workspace_id", w.id).eq("kind", "updates");
  const rows = (data ?? []) as { period: string; sent_at: string }[];
  if (rows.some((r) => Date.now() - Date.parse(r.sent_at) < 28 * DAY)) return false;
  const sentIds = new Set(rows.flatMap((r) => r.period.split(",")));
  const items = freshNews(WHATS_NEW, sentIds, today);
  if (!items.length) return false;
  const month = new Date(`${today}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  return once(db, w.id, "updates", items.map((x) => x.id).join(","), () => emailMembers(db, w.id, "updates", (f) => whatsNewEmail({ items, app: app(), month }, f)));
}

export async function sendJourney(db: SupabaseClient) {
  if (process.env.NURTURE_OFF?.trim() === "1") return { sent: 0 };
  let res = await db.from("workspaces").select("id, name, plan, timezone");
  if (res.error) res = (await db.from("workspaces").select("id, name, plan")) as typeof res;
  if (res.error) throw new Error(res.error.message);
  let sent = 0;
  for (const w of (res.data ?? []) as Ws[]) {
    try {
      const t = local(w.timezone);
      if (t.hour < 9 || t.hour >= 18) continue;
      const e = await entitlement(w.id);
      if (e.readOnly) continue;
      const { data: all } = await db.from("brands").select("id, name, created_by_key").eq("workspace_id", w.id).order("created_at");
      const brands = ((all ?? []) as BrandRow[]).filter((b) => !isPartnerBrand(b));
      if (await teammates(db, w, brands)) sent++;
      if (brands.length && (await milestones(db, w, brands, t.date))) sent++;
      // The first weekday of the month: the 1st, or the Monday after a weekend.
      const dom = Number(t.date.slice(8));
      const firstWeekday = (dom === 1 && t.weekday !== "Sat" && t.weekday !== "Sun") || (t.weekday === "Mon" && dom <= 3);
      if (firstWeekday && PAYING.has(e.plan) && brands.length && (await monthly(db, w, brands, t.date))) sent++;
      if (await updates(db, w, t.date)) sent++;
    } catch (err) {
      console.error(`Journey emails for ${w.id} failed:`, err instanceof Error ? err.message : err);
    }
  }
  return { sent };
}
