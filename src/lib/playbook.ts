import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Brand } from "./db";
import { appUrl } from "./emailKit";
import { lessonPrompt, playbookEmail } from "./emails";
import { entitlement } from "./entitlements";
import { localNow, emailPlaybook } from "./notify";
import { isLifecycle, sendExtra, signer } from "./nurture";
import { listOf } from "./nurturePlan";
import { isPartnerBrand } from "./partnerBrand";
import { askUrl, pickLesson } from "./playbookPlan";

// Playbook lessons: two a week, each one idea and one Zippie prompt to run. Which one goes out when:
// src/lib/playbookPlan.ts. The words: src/lib/emails.ts (playbookEmail). Runs about hourly with the other nudges.
//
// Settings (optional):
//   PLAYBOOK_OFF=1      stops them
//   NURTURE_SIGN_NAME   signs them and sends them from that person's name, like the welcome email

const HOUR = 36e5;
const DAY = 864e5;
/** No lesson within this many hours of another app email to the same workspace. */
const QUIET_HOURS = 20;

type Ws = { id: string; created_at: string; timezone?: string | null };
type BrandRow = Pick<Brand, "id" | "name" | "domain" | "topics"> & { profile: Record<string, unknown> | null; created_by_key?: string | null };

/** One workspace: work out its state, pick a lesson, claim it in email_log and send. True when a lesson went out. */
async function playbookOne(db: SupabaseClient, w: Ws): Promise<boolean> {
  const e = await entitlement(w.id);
  if (e.readOnly) return false;

  const now = Date.now();
  const { data: log } = await db.from("email_log").select("kind, sent_at").eq("workspace_id", w.id);
  const rows = (log ?? []) as { kind: string; sent_at: string }[];
  const sent = new Set(rows.filter((r) => r.kind.startsWith("playbook:")).map((r) => r.kind.slice("playbook:".length)));
  const sentRecently = rows.some((r) => isLifecycle(r.kind) && now - Date.parse(r.sent_at) < QUIET_HOURS * HOUR);

  // A partner's customers' brands are never in these emails (src/lib/partnerBrand.ts).
  const { data: brandData } = await db.from("brands").select("id, name, domain, topics, profile, created_by_key").eq("workspace_id", w.id).order("created_at");
  const brand = ((brandData ?? []) as BrandRow[]).find((b) => !isPartnerBrand(b));
  if (!brand) return false;
  const { data: anyMetric } = await db.from("daily_metrics").select("day").eq("brand_id", brand.id).limit(1);

  const local = localNow(w.timezone ?? null);
  const lesson = pickLesson({
    ageDays: (now - Date.parse(w.created_at)) / DAY,
    hasAnswers: Boolean(anyMetric?.length),
    hasSite: Boolean(brand.domain),
    weekday: local.weekday,
    localHour: local.hour,
    sent,
    sentRecently,
  });
  if (!lesson) return false;

  const name = brand.name.toLowerCase();
  const data = {
    lesson,
    brand: brand.name,
    site: brand.domain,
    rival: listOf(brand.profile?.competitors).find((c) => c.toLowerCase() !== name) ?? null,
    topic: (brand.topics ?? []).map((t) => t?.name?.trim().toLowerCase()).find((t): t is string => Boolean(t)) ?? null,
    sign: signer(),
  };
  const url = askUrl(appUrl(), brand.id, lessonPrompt(data));

  // The log row goes in first, so two runs at once never send twice.
  const kind = `playbook:${lesson}`;
  const { error } = await db.from("email_log").insert({ workspace_id: w.id, kind, period: "once" });
  if (error) return false;
  const n = await emailPlaybook(db, w.id, (f) => playbookEmail({ ...data, url }, f), sendExtra(true)).catch((err) => {
    console.error(`Playbook ${lesson} failed:`, err instanceof Error ? err.message : err);
    return 0;
  });
  if (n) return true;
  await db.from("email_log").delete().eq("workspace_id", w.id).eq("kind", kind).eq("period", "once");
  return false;
}

export async function sendPlaybook(db: SupabaseClient) {
  if (process.env.PLAYBOOK_OFF?.trim() === "1") return { sent: 0, skipped: "PLAYBOOK_OFF is set." };
  let res = await db.from("workspaces").select("id, created_at, timezone");
  // Before 034_settings.sql there is no time zone. Use UTC.
  if (res.error) res = await db.from("workspaces").select("id, created_at");
  if (res.error) throw new Error(res.error.message);
  // One workspace at a time, so sends stay under Resend's rate limit.
  const sent = await ((res.data ?? []) as unknown as Ws[]).reduce(async (count, w) => {
    const before = await count;
    const ok = await playbookOne(db, w).catch((err) => {
      console.error(`Playbook for ${w.id} failed:`, err instanceof Error ? err.message : err);
      return false;
    });
    return before + (ok ? 1 : 0);
  }, Promise.resolve(0));
  return { sent };
}
