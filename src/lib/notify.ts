import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Run } from "./chats";
import { listRuns } from "./db";
import { emailReady, sendBuilt, type EmailExtra } from "./email";
import type { Email } from "./emailKit";
import { alertEmail, inboxEmail, weeklyEmail, type AlertData, type Footer, type InboxData, type WeeklyBrand } from "./emails";
import { entitlement } from "./entitlements";
import { brandStats, promptMoves } from "./metrics";
import { isPartnerBrand } from "./partnerBrand";
import { dailyMetrics } from "./dailyMetrics";
import { weekOf } from "./visibility";

// Notification emails people choose in Settings → Notifications (supabase/035_notifications.sql):
//   weekly: a Monday summary of each brand's AI visibility,
//   alerts: visibility moved by the alert size, or a competitor overtook a brand (Pro and up),
//   jobs:   a Content Plan or a brief finished or failed, sent to the person who started it,
//   tips:   getting-started emails, then the paying run, to the person who made it (src/lib/nurture.ts),
//   milestones, monthly, updates: good news, the monthly recap and what's new (src/lib/emailJourney.ts, 112_email_journey.sql).
//   playbook: two short lessons a week, to every member (src/lib/playbook.ts, 117_playbook.sql). Off for now.
// Every email carries a one-click unsubscribe link for its kind. What each email says: src/lib/emails.ts.
// A brand a partner made (src/lib/partnerBrand.ts) is in none of them: its customer never sees Arrowsterr.

export type Kind = "weekly" | "alerts" | "jobs" | "tips" | "milestones" | "monthly" | "updates" | "playbook";
export const KINDS: Record<Kind, string> = {
  weekly: "the weekly summary",
  alerts: "visibility alerts",
  jobs: "Content Plan, brief and inbox updates",
  tips: "tips and feature emails",
  milestones: "milestone emails",
  monthly: "the monthly recap",
  updates: "what's new emails",
  playbook: "playbook lessons",
};

const app = () => process.env.APP_URL?.trim().replace(/\/+$/, "") || "https://app.arrowsterr.com";
const secret = () => process.env.CRON_SECRET?.trim() || process.env.SUPABASE_SECRET_KEY?.trim() || "";
const DAY = 864e5;

/** A signature for an unsubscribe link, so nobody can turn off someone else's emails. */
function sign(user: string, ws: string, kind: Kind) {
  return createHmac("sha256", secret()).update(`${user}.${ws}.${kind}`).digest("base64url").slice(0, 32);
}

export function signedOk(user: string, ws: string, kind: string, sig: string) {
  if (!secret() || !(kind in KINDS)) return false;
  const want = Buffer.from(sign(user, ws, kind as Kind));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

export const unsubscribeUrl = (user: string, ws: string, kind: Kind) => `${app()}/api/notifications/unsubscribe?u=${user}&w=${ws}&k=${kind}&s=${sign(user, ws, kind)}`;

type Person = { user_id: string; email: string; name?: string | null };

/**
 * Each person's name for the greeting: the one they set in Settings, or the one from signing up (Google gives one).
 * A person with neither is left out, so their email says "Hi there,".
 */
export async function namesOf(db: SupabaseClient, ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!ids.length) return names;
  const { data } = await db.from("profiles").select("id, full_name").in("id", ids);
  for (const p of (data ?? []) as { id: string; full_name: string | null }[]) if (p.full_name?.trim()) names.set(p.id, p.full_name.trim());
  for (const id of ids.filter((x) => !names.has(x))) {
    const { data: u } = await db.auth.admin.getUserById(id).catch(() => ({ data: null }));
    const meta = (u?.user?.user_metadata ?? {}) as Record<string, unknown>;
    const name = [meta.full_name, meta.name, meta.given_name].find((v): v is string => typeof v === "string" && v.trim().length > 0);
    if (name) names.set(id, name.trim());
  }
  return names;
}

/** Members who get this kind of email: everyone, minus those who turned it off. Narrowed to `only` when given. */
async function recipients(db: SupabaseClient, ws: string, kind: Kind, only?: string[]): Promise<Person[]> {
  let q = db.from("workspace_members").select("user_id, email").eq("workspace_id", ws);
  if (only) q = q.in("user_id", only);
  const { data: members } = await q;
  const { data: prefs, error } = await db.from("notification_prefs").select(`user_id, ${kind}`).eq("workspace_id", ws);
  // Before 035_notifications.sql there are no choices yet, so everyone gets everything.
  const off = new Set(error ? [] : ((prefs ?? []) as unknown as Record<string, unknown>[]).filter((p) => p[kind] === false).map((p) => String(p.user_id)));
  const people = ((members ?? []) as Person[]).filter((m) => m.email && !off.has(m.user_id));
  const names = await namesOf(db, people.map((m) => m.user_id)).catch(() => new Map<string, string>());
  return people.map((m) => ({ ...m, name: names.get(m.user_id) ?? null }));
}

/** Send one email per person, each with their own unsubscribe link. Returns how many went out. */
async function sendEach(people: Person[], ws: string, kind: Kind, build: (footer: Footer) => Email, extra: EmailExtra = {}) {
  let sent = 0;
  for (const p of people) {
    const url = unsubscribeUrl(p.user_id, ws, kind);
    const footer: Footer = {
      name: p.name ?? null,
      text: `You get ${KINDS[kind]} for this workspace.`,
      links: [
        { label: "Unsubscribe", url },
        { label: "Choose your emails", url: `${app()}/settings/notifications` },
      ],
    };
    try {
      if (await sendBuilt([p.email], build(footer), { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }, { ...extra, optional: true })) sent++;
    } catch (e) {
      console.error(`Email ${kind} to ${p.email} failed:`, e instanceof Error ? e.message : e);
    }
  }
  return sent;
}

/** Claim an email once per workspace, kind and period (email_log). False when it was already sent. */
async function claim(db: SupabaseClient, ws: string, kind: string, period: string) {
  const { error } = await db.from("email_log").insert({ workspace_id: ws, kind, period });
  return !error;
}

/** Runs whose UTC day is in [from, to). */
const between = (runs: Run[], from: string, to: string) => runs.filter((r) => r.at.slice(0, 10) >= from && r.at.slice(0, 10) < to);

// ─────────────── alerts ───────────────

/** Email the day's visibility alert for a brand. Called after the Slack alert, once per brand and day. */
export async function emailAlert(db: SupabaseClient, ws: string, brand: { id: string; name: string }, day: string, data: Omit<AlertData, "brand" | "day" | "url" | "lost"> & { prevDay: string }) {
  if (!emailReady()) return 0;
  const { data: own } = await db.from("brands").select("created_by_key").eq("id", brand.id).maybeSingle();
  if (isPartnerBrand(own as { created_by_key?: string | null } | null)) return 0;
  if (!(await claim(db, ws, `alert:${brand.id}`, day))) return 0;
  const people = await recipients(db, ws, "alerts");
  if (!people.length) return 0;
  // The prompts the brand dropped out of since the check before. Optional: the alert still goes out without them.
  const runs = (await listRuns(db, brand.id, 4).catch(() => [])) as Run[];
  const next = new Date(Date.parse(`${day}T00:00:00Z`) + DAY).toISOString().slice(0, 10);
  const { lost } = promptMoves(between(runs, day, next), between(runs, data.prevDay, day), brand.name);
  const mail: AlertData = { ...data, brand: brand.name, day: new Date(`${day}T12:00:00Z`), lost, url: `${app()}/prompts?brand=${brand.id}` };
  return sendEach(people, ws, "alerts", (footer) => alertEmail(mail, footer));
}

// ─────────────── jobs ───────────────

/** Tell the person who started a Content Plan or a brief that it finished or failed. */
export async function emailJob(db: SupabaseClient, ws: string, userId: string | null | undefined, build: (footer: Footer) => Email) {
  if (!userId || !emailReady()) return 0;
  const people = await recipients(db, ws, "jobs", [userId]);
  return sendEach(people, ws, "jobs", build);
}

// ─────────────── Content plan inbox ───────────────

/** An alert waits this long before it's emailed, so one read in the app sends nothing. */
const INBOX_WAIT_MS = 10 * 60 * 1000;
const INBOX_BATCH = 500;
type InboxRow = { id: string; workspace_id: string; user_id: string; kind: InboxData["alerts"][number]["kind"]; text: string };

/**
 * Email each person their unread Content plan alerts (supabase/109_content_projects.sql), one email per person and
 * workspace, under the "jobs" choice in Settings → Notifications. Each alert is emailed once. Runs every worker tick.
 */
export async function emailContentAlerts(db: SupabaseClient) {
  if (!emailReady()) return 0;
  const before = new Date(Date.now() - INBOX_WAIT_MS).toISOString();
  const { data, error } = await db.from("content_alerts").select("id, workspace_id, user_id, kind, text").is("emailed_at", null).is("read_at", null).lt("created_at", before).order("created_at").limit(INBOX_BATCH);
  // Before 109 there is no inbox yet.
  if (error || !data?.length) return 0;
  const rows = data as InboxRow[];
  // Claim them first, so a slow send never mails the same alert twice.
  await db.from("content_alerts").update({ emailed_at: new Date().toISOString() }).in("id", rows.map((r) => r.id));
  const groups = new Map<string, InboxRow[]>();
  rows.forEach((r) => groups.set(`${r.workspace_id}:${r.user_id}`, [...(groups.get(`${r.workspace_id}:${r.user_id}`) ?? []), r]));
  let sent = 0;
  for (const list of groups.values()) {
    const { workspace_id: ws, user_id: user } = list[0]!;
    const { data: w } = await db.from("workspaces").select("name").eq("id", ws).maybeSingle();
    const people = await recipients(db, ws, "jobs", [user]);
    const mail: InboxData = { workspace: (w as { name: string } | null)?.name ?? "your workspace", alerts: list.map((r) => ({ kind: r.kind, text: r.text })), url: `${app()}/content-plan` };
    sent += await sendEach(people, ws, "jobs", (footer) => inboxEmail(mail, footer));
  }
  return sent;
}

/** A getting-started email to one person, unless they turned tips off. Returns how many went out (0 or 1). */
export async function emailTips(db: SupabaseClient, ws: string, userId: string, build: (footer: Footer) => Email, extra: EmailExtra = {}) {
  if (!emailReady()) return 0;
  const people = await recipients(db, ws, "tips", [userId]);
  return sendEach(people, ws, "tips", build, extra);
}

/** A playbook lesson to every member who kept playbook lessons on. Returns how many went out. */
export async function emailPlaybook(db: SupabaseClient, ws: string, build: (footer: Footer) => Email, extra: EmailExtra = {}) {
  if (!emailReady()) return 0;
  // Until 117_playbook.sql adds the column, Unsubscribe can't save, so no lesson goes out.
  const { error } = await db.from("notification_prefs").select("playbook").limit(1);
  if (error) return 0;
  const people = await recipients(db, ws, "playbook");
  return sendEach(people, ws, "playbook", build, extra);
}

const billingUrl = () => `${app()}/settings/billing`;

/** Account emails to the workspace's owners and admins (trial, tasks, billing), one each so each is greeted by name. */
export async function emailAdmins(db: SupabaseClient, ws: string, build: (footer: Footer) => Email) {
  if (!emailReady()) return false;
  const { data } = await db.from("workspace_members").select("user_id, email, role").eq("workspace_id", ws).in("role", ["owner", "admin"]);
  const seen = new Set<string>();
  const people = ((data ?? []) as { user_id: string; email: string | null }[]).filter((m): m is { user_id: string; email: string } => Boolean(m.email) && !seen.has(m.email!) && Boolean(seen.add(m.email!)));
  const names = await namesOf(db, people.map((m) => m.user_id)).catch(() => new Map<string, string>());
  let sent = false;
  for (const p of people) {
    const footer: Footer = { name: names.get(p.user_id) ?? null, text: "You get this because you're an admin of this workspace.", links: [{ label: "Billing", url: billingUrl() }] };
    if (await sendBuilt([p.email], build(footer)).catch(() => false)) sent = true;
  }
  return sent;
}

/** One email per member who keeps this kind on, narrowed to `only` when given. Returns how many went out. */
export async function emailMembers(db: SupabaseClient, ws: string, kind: Kind, build: (footer: Footer) => Email, only?: string[]) {
  if (!emailReady()) return 0;
  const people = await recipients(db, ws, kind, only);
  return sendEach(people, ws, kind, build);
}

// ─────────────── weekly summary ───────────────

/** The local weekday (0 Sunday), hour and date in a time zone. */
export function localNow(tz: string | null) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz || "UTC", weekday: "short", hour: "numeric", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return { weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday), hour: Number(parts.hour), date: `${parts.year}-${parts.month}-${parts.day}` };
}

/** Position, sentiment and the prompts gained and lost this week, from the saved runs. Empty when they can't load. */
async function weekDetail(db: SupabaseClient, brand: { id: string; name: string; domain: string | null }, today: string) {
  const start = new Date(Date.parse(`${today}T00:00:00Z`) - 7 * DAY).toISOString().slice(0, 10);
  const prevStart = new Date(Date.parse(`${today}T00:00:00Z`) - 14 * DAY).toISOString().slice(0, 10);
  try {
    const runs = (await listRuns(db, brand.id, 16)) as Run[];
    const now = between(runs, start, today);
    const before = between(runs, prevStart, start);
    const me = brandStats(now.flatMap((r) => r.chats), { name: brand.name, domain: brand.domain ?? "" }).find((s) => s.isYou);
    const { gained, lost } = promptMoves(now, before, brand.name);
    return { position: me?.position ?? null, sentiment: me?.sentiment ?? null, gained, lost };
  } catch (e) {
    console.error(`Weekly detail for ${brand.name} failed:`, e instanceof Error ? e.message : e);
    return {};
  }
}

/**
 * Monday from 8am in each workspace's time zone (Settings → General), once per week: the summary for every brand
 * with answers in the last 7 days. Runs about hourly from the worker and the cron.
 */
export async function sendWeekly(db: SupabaseClient) {
  if (!emailReady()) return { sent: 0 };
  let { data: list, error } = await db.from("workspaces").select("id, name, timezone");
  // Before 034_settings.sql there is no time zone. Use UTC.
  if (error) ({ data: list, error } = await db.from("workspaces").select("id, name"));
  if (error) throw new Error(error.message);
  let sent = 0;
  for (const w of (list ?? []) as { id: string; name: string; timezone?: string | null }[]) {
    let local;
    try {
      local = localNow(w.timezone ?? null);
    } catch {
      local = localNow(null);
    }
    if (local.weekday !== 1 || local.hour < 8) continue;
    const e = await entitlement(w.id);
    if (e.readOnly) continue;
    const { data: all } = await db.from("brands").select("id, name, domain, created_by_key").eq("workspace_id", w.id).order("created_at");
    const brands = ((all ?? []) as { id: string; name: string; domain: string | null; created_by_key?: string | null }[]).filter((b) => !isPartnerBrand(b));
    if (!brands.length) continue;
    if (!(await claim(db, w.id, "weekly", local.date))) continue;

    const since = new Date(Date.parse(`${local.date}T00:00:00Z`) - 14 * DAY).toISOString().slice(0, 10);
    const weeks: (WeeklyBrand & { id: string })[] = [];
    try {
      for (const b of brands) {
        const week = weekOf(await dailyMetrics(db, b.id, since, local.date), local.date);
        if (!week) continue;
        weeks.push({ id: b.id, name: b.name, ...week, ...(await weekDetail(db, b, local.date)) });
      }
    } catch (e) {
      // Give the claim back, so the email goes out on the next hourly try with the whole week in it.
      console.error("Weekly email waits:", w.id, e instanceof Error ? e.message : e);
      await db.from("email_log").delete().eq("workspace_id", w.id).eq("kind", "weekly").eq("period", local.date);
      continue;
    }
    if (!weeks.length) continue;
    const people = await recipients(db, w.id, "weekly");
    const to = new Date(Date.parse(`${local.date}T12:00:00Z`) - DAY);
    const from = new Date(to.getTime() - 6 * DAY);
    const url = weeks.length === 1 ? `${app()}/prompts?brand=${weeks[0].id}` : `${app()}/prompts`;
    sent += await sendEach(people, w.id, "weekly", (footer) => weeklyEmail({ workspace: w.name, from, to, brands: weeks, url, appUrl: app() }, footer));
  }
  return { sent };
}
