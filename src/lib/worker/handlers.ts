import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { runAgent } from "../agent";
import { allRows } from "../allRows";
import { readAnswer } from "../answer";
import { runBrief } from "../brief";
import { BRAND_CHECK_VERSION, cleanMentions, notBrand } from "../brandNames";
import { askJson } from "../claude";
import { CONTENT_SLUGS, pieceHref } from "../contentRoutes";
import type { Chat } from "../chats";
import { getTask, postTasks, type DfsAnswer, type DfsEngine } from "../dataforseo";
import { answerRows, saveAnswers, type Profile } from "../db";
import { askEngine, availableEngines, viaDfs, WEEKLY_ENGINES, type Engine } from "../engines";
import { entitlement } from "../entitlements";
import { enqueue, enqueueMany, finish, rateOk, retry, type Job } from "../jobs";
import { cardNamesBrand } from "../shopDetect";
import { queueShopWork } from "../shopServer";
import { queueMatching, saveCards } from "../shopMatchServer";
import { queueShopRuns } from "../shopRunsServer";
import { afterDaily, dispatch, eventBrandOf } from "../integrations";
import { emailContentAlerts, emailJob } from "../notify";
import { briefEmail, planEmail } from "../emails";
import type { Brief } from "../briefTypes";
import type { AgentResult } from "../research";
import { articleResearchJob } from "../articleResearchServer";
import { writerBriefJob, writerDraftJob } from "../writerServer";
import { agentRunJob } from "../visuals/server";
import { wpPublishJob } from "../wpSyncServer";
import { queueReportSends } from "../scheduleServer";
import { runAutopilots } from "../zippieWriter";
import { queueZippieTasks } from "../zippieTasksServer";
import { queueGraph, queueGraphs } from "../graphServer";
import { queueAnalyticsSyncs } from "../seoAnalyticsServer";
import { queueDraftSyncs } from "../draftImport";
import { runMigrations } from "../migrationsServer";
import { applySet, preparePlay, undoSet } from "../plays";
import { checkDue, promptAllowance } from "../plans";
import type { PlanBrief } from "../research";

// What each kind of job does. A handler either finishes its job, or puts it back with retry().
// Throwing counts as a failed attempt: the worker retries it with a growing wait.

export const LIMIT = "Daily limit reached. This workspace used all its AI answers for today.";
const STALE_MS = 20 * 3600_000; // a daily run still open after this is closed
const GIVE_UP_MS = 3 * 3600_000; // a DataForSEO task still queued after this is marked failed
const WINDOW_MIN = 20 * 60; // daily checks start between 00:00 and 20:00 UTC, one slot per brand

const promptKey = (p: string) => p.toLowerCase().replace(/\s+/g, " ").trim();
const failed = (engine: string, prompt: string, error: string): Chat => ({ engine, prompt, text: "", sources: [], brands: [], error });
const slim = (c: Chat) => ({ ...c, answered: Boolean(c.text), text: "" }); // saved chats drop the long text
const seed = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 100003, 7);
const today = () => new Date().toISOString().slice(0, 10);

/** The minute of the day (UTC) a brand's daily check starts. Spreads the load over the day. */
export const slotOf = (brandId: string) => seed(brandId) % WINDOW_MIN;

// ─────────────── schedule: start today's runs that are due ───────────────
/** The day the late check last ran in this process. It's safe to run again: one late alert per piece and day. */
let lateDay = "";
async function lateCheck(db: SupabaseClient) {
  const day = today();
  if (lateDay === day) return;
  const { error } = await db.rpc("content_late_check");
  // Before 109 the function is missing: try again next tick.
  if (error) throw new Error(error.message);
  lateDay = day;
}

export async function schedule(db: SupabaseClient, job: Job) {
  // New database files first (migrationsServer.ts), so the work below sees the newest tables.
  await runMigrations().catch((e) => console.error("Migration failed:", e instanceof Error ? e.message : e));
  // Scheduled reports due this tick (docs/reports.md, section 32.4). A failure here never holds up the daily checks.
  await queueReportSends(db).catch((e) => console.error("Report schedules failed:", e instanceof Error ? e.message : e));
  await queueShopWork(db).catch((e) => console.error("AI Shopping jobs failed:", e instanceof Error ? e.message : e));
  await queueMatching(db).catch((e) => console.error("AI Shopping matching failed:", e instanceof Error ? e.message : e));
  await queueShopRuns(db).catch((e) => console.error("AI Shopping runs failed:", e instanceof Error ? e.message : e));
  // Search Console and GA4 for the Analytics page, once a day per connected brand (seoAnalyticsServer.ts).
  await queueAnalyticsSyncs(db).catch((e) => console.error("Analytics sync failed:", e instanceof Error ? e.message : e));
  // Google Drive folders synced into Drafts (draftImport.ts), each about once a day.
  await queueDraftSyncs(db).catch((e) => console.error("Drafts folder sync failed:", e instanceof Error ? e.message : e));
  // The Writer's Autopilot (zippieWriter.ts): brands whose daily writing is due start their best Calendar pieces.
  await runAutopilots(db).catch((e) => console.error("Writer Autopilot failed:", e instanceof Error ? e.message : e));
  // Zippie's scheduled tasks (zippieTasksServer.ts): one job for each task due this tick.
  await queueZippieTasks(db).catch((e) => console.error("Zippie scheduled tasks failed:", e instanceof Error ? e.message : e));
  // Each brand's knowledge graph (graphServer.ts), when it's missing or a day old.
  await queueGraphs(db).catch((e) => console.error("Knowledge graphs failed:", e instanceof Error ? e.message : e));
  // The Content plan (109_content_projects.sql): a late alert for each piece past its due date, once a day, then
  // emails for alerts nobody read in the app.
  await lateCheck(db).catch((e) => console.error("Content plan late check failed:", e instanceof Error ? e.message : e));
  await emailContentAlerts(db).catch((e) => console.error("Content plan emails failed:", e instanceof Error ? e.message : e));
  const engines = availableEngines();
  if (!engines.length) return finish(job.id);
  const now = new Date();
  const minute = now.getUTCHours() * 60 + now.getUTCMinutes();
  const dayStart = `${today()}T00:00:00Z`;

  // Close daily runs that never finished, so a crash never blocks tomorrow.
  await db.from("runs").update({ status: "done" }).eq("source", "daily").eq("status", "running").lt("at", new Date(Date.now() - STALE_MS).toISOString());

  type DueBrand = { id: string; workspace_id: string; name: string; domain: string; prompts: string[] | null; daily: boolean };
  const { data: all, error } = await allRows((from, to) => db.from("brands").select("id, workspace_id, name, domain, prompts, daily").order("created_at").order("id").range(from, to));
  if (error) throw new Error(error.message);
  const brands = all as DueBrand[];
  // Without the full list of today's runs, brands would be checked and paid for again. So stop, and try again.
  const { data: ran, error: ranError } = await allRows((from, to) => db.from("runs").select("brand_id").eq("source", "daily").gte("at", dayStart).order("id").range(from, to));
  if (ranError) throw new Error(ranError.message);
  const started = new Set((ran as { brand_id: string }[]).map((r) => r.brand_id));
  const due = brands.filter((b) => b.daily && b.prompts?.length && !started.has(b.id) && slotOf(b.id) <= minute);

  const allowance = new Map<string, Map<string, number>>();
  for (const b of due) {
    const e = await entitlement(b.workspace_id);
    if (e.readOnly) continue;
    // Only what the plan covers is checked. The rest stays paused until the plan grows.
    if (!allowance.has(b.workspace_id)) allowance.set(b.workspace_id, promptAllowance(brands.filter((x) => x.workspace_id === b.workspace_id), e.limits));
    const prompts: string[] = (b.prompts as string[]).slice(0, allowance.get(b.workspace_id)!.get(b.id) ?? 0);
    if (!prompts.length) continue;
    // Weekly plans check each brand on its own day of the week, so the load stays even.
    if (!checkDue(seed(b.id), e.limits.checkEvery)) continue;
    // Claude and Perplexity answer through their own paid APIs, so they are checked once a week, on the brand's own day.
    const list = engines.filter((en) => (!WEEKLY_ENGINES.includes(en) || checkDue(seed(b.id), 7)) && (!e.limits.engines || e.limits.engines.includes(en)));
    if (!list.length) continue;
    const { data: run, error: err } = await db
      .from("runs")
      .insert({ workspace_id: b.workspace_id, brand_id: b.id, source: "daily", status: "running", engines: list, prompts, chats: [], expected: list.length * prompts.length })
      .select("id")
      .single();
    if (err?.code === "23505") continue; // another worker just started it (123_one_daily_run.sql)
    if (err || !run) throw new Error(err?.message ?? "Could not start a run.");
    await enqueueMany(
      list.flatMap((engine) =>
        prompts.map((prompt, i) => ({
          kind: "check" as const,
          workspace_id: b.workspace_id,
          key: `check:${run.id}:${engine}:${i}`,
          payload: { runId: run.id, brandId: b.id, brand: b.name, domain: b.domain, engine, prompt, day: today() },
        })),
      ),
    );
  }
  // Brands whose saved answers predate the current brand check get one cleanup. Before the migration this does nothing.
  const { data: unchecked } = await db.from("brands").select("id, workspace_id").lt("brands_checked", BRAND_CHECK_VERSION).limit(50);
  if (unchecked?.length) {
    await enqueueMany(unchecked.map((b) => ({ kind: "clean_brands" as const, workspace_id: b.workspace_id, key: `clean_brands:${BRAND_CHECK_VERSION}:${b.id}`, payload: { brandId: b.id } })));
  }
  await finish(job.id);
}

// ─────────────── check: one prompt on one AI for one brand ───────────────
type CheckPayload = { runId: string; brandId: string; brand: string; domain: string; engine: Engine; prompt: string; day: string; taskId?: string | null; postedAt?: number; counted?: boolean };

async function shared(db: SupabaseClient, p: CheckPayload): Promise<DfsAnswer | null> {
  const { data } = await db.from("shared_answers").select("answer").eq("engine", p.engine).eq("prompt_key", promptKey(p.prompt)).eq("day", p.day).maybeSingle();
  return (data?.answer as DfsAnswer | undefined) ?? null;
}
async function share(db: SupabaseClient, p: CheckPayload, answer: DfsAnswer) {
  await db.from("shared_answers").upsert({ engine: p.engine, prompt_key: promptKey(p.prompt), day: p.day, answer }, { onConflict: "engine,prompt_key,market,day", ignoreDuplicates: true });
}

/** Save the chat to its run. When it was the run's last chat, queue its daily numbers. */
async function record(db: SupabaseClient, job: Job, p: CheckPayload, chat: Chat) {
  if (chat.text) await saveAnswers(db, answerRows([chat], { workspace_id: job.workspace_id!, brand_id: p.brandId, run_id: p.runId, at: new Date().toISOString() }));
  const { data: last, error } = await db.rpc("append_chat", { p_run: p.runId, p_chat: slim(chat) });
  if (error) throw new Error(error.message);
  if (last) await enqueue("rollup", { runId: p.runId }, { workspaceId: job.workspace_id, key: `rollup:${p.runId}` });
  await finish(job.id);
}

/** Count one answer against the workspace's daily limit, once per job. */
async function counted(db: SupabaseClient, job: Job, p: CheckPayload) {
  if (p.counted) return true;
  const { data, error } = await db.rpc("take_answer", { p_ws: job.workspace_id });
  if (error) throw new Error(error.message);
  if (data) p.counted = true;
  return Boolean(data);
}

export async function check(db: SupabaseClient, job: Job) {
  const p = job.payload as unknown as CheckPayload;
  if (job.attempts >= job.max_attempts) return record(db, job, p, failed(p.engine, p.prompt, `${p.engine}: gave up after ${job.attempts} tries.`));

  let answer = await shared(db, p);
  if (!answer && viaDfs(p.engine)) {
    const engine = p.engine as DfsEngine;
    if (!p.taskId) {
      // Queue the question at DataForSEO (the cheap way). The answer is ready in up to about 45 minutes.
      if (!(await rateOk("dataforseo"))) return retry(job.id, "rate limit", 20, { count: false });
      if (!(await counted(db, job, p))) return record(db, job, p, failed(p.engine, p.prompt, LIMIT));
      const [id] = await postTasks(engine, [p.prompt]);
      if (!id) return record(db, job, p, failed(p.engine, p.prompt, `${p.engine}: DataForSEO did not accept this task.`));
      return retry(job.id, "waiting on DataForSEO", 300, { payload: { ...p, taskId: id, postedAt: Date.now() }, count: false });
    }
    const t = await getTask(engine, p.taskId);
    if (t.state === "waiting") {
      if (Date.now() - (p.postedAt ?? Date.now()) > GIVE_UP_MS) return record(db, job, p, failed(p.engine, p.prompt, `${p.engine}: DataForSEO took too long.`));
      return retry(job.id, "waiting on DataForSEO", 180, { count: false });
    }
    if (t.state === "failed") return record(db, job, p, failed(p.engine, p.prompt, t.error));
    answer = t.answer;
    await share(db, p, answer);
  } else if (!answer) {
    const provider = { ChatGPT: "openai", Gemini: "gemini", Claude: "anthropic", Perplexity: "perplexity" }[p.engine as string] ?? "other";
    if (!(await rateOk(provider))) return retry(job.id, "rate limit", 15, { count: false });
    if (!(await counted(db, job, p))) return record(db, job, p, failed(p.engine, p.prompt, LIMIT));
    try {
      answer = await askEngine(p.engine, p.prompt);
    } catch (e) {
      // Keep the counted flag, so the retry does not count this answer twice.
      await retry(job.id, e instanceof Error ? e.message : String(e), 30 * 2 ** job.attempts, { payload: { ...p } });
      return;
    }
    await share(db, p, answer);
  } else if (!(await counted(db, job, p))) {
    return record(db, job, p, failed(p.engine, p.prompt, LIMIT));
  }
  // Only the brand reading runs per brand. The answer itself was paid for once.
  await seenCards(db, p, answer);
  if (job.workspace_id) await saveCards(db, { workspaceId: job.workspace_id, brandId: p.brandId, engine: p.engine, prompt: p.prompt, day: p.day }, answer);
  await record(db, job, p, await readAnswer(p.engine, p.prompt, answer, p.brand, p.domain));
}

/** Product cards that name the brand, for AI Shopping detection (shopDetect.ts). Never stops the check. */
async function seenCards(db: SupabaseClient, p: CheckPayload, answer: DfsAnswer) {
  try {
    if (!answer.cards?.length) return;
    const n = answer.cards.filter((c) => cardNamesBrand(c, p.brand, p.domain)).length;
    if (!n) return;
    const { error } = await db.from("shop_seen").upsert({ brand_id: p.brandId, day: p.day, engine: p.engine, prompt: p.prompt.slice(0, 500), cards: n }, { onConflict: "brand_id,day,engine,prompt" });
    if (error) console.error("AI Shopping cards not saved:", error.message);
  } catch (e) {
    console.error("AI Shopping cards not saved:", e instanceof Error ? e.message : e);
  }
}

// ─────────────── rollup: the daily numbers for a finished run ───────────────
export async function rollup(db: SupabaseClient, job: Job) {
  const { runId } = job.payload as { runId: string };
  const { data: run } = await db.from("runs").select("brand_id, workspace_id, at, chats").eq("id", runId).maybeSingle();
  if (!run) return finish(job.id);
  const { data: brand } = await db.from("brands").select("name").eq("id", run.brand_id).maybeSingle();
  const you = (brand?.name ?? "").toLowerCase();
  const day = String(run.at).slice(0, 10);
  type Row = { brand_id: string; workspace_id: string; day: string; engine: string; named: string; is_you: boolean; answers: number; mentions: number; position_sum: number; sentiment_sum: number };
  const rows = new Map<string, Row>();
  const row = (engine: string, named: string) => {
    const k = `${engine}\n${named}`;
    if (!rows.has(k)) rows.set(k, { brand_id: run.brand_id, workspace_id: run.workspace_id, day, engine, named, is_you: named.toLowerCase() === you, answers: 0, mentions: 0, position_sum: 0, sentiment_sum: 0 });
    return rows.get(k)!;
  };
  for (const c of (run.chats ?? []) as Chat[]) {
    if (c.error || !(c.answered ?? Boolean(c.text))) continue;
    row(c.engine, "").answers++;
    for (const b of cleanMentions(c.brands, [brand?.name ?? ""])) {
      const r = row(c.engine, b.name);
      r.mentions++;
      r.position_sum += b.position;
      r.sentiment_sum += b.sentiment;
    }
  }
  // Every brand row also carries the day's answer count for its AI, so a share is mentions / answers.
  for (const r of rows.values()) r.answers = rows.get(`${r.engine}\n`)?.answers ?? r.answers;
  const list = [...rows.values()];
  for (let i = 0; i < list.length; i += 500) {
    const { error } = await db.from("daily_metrics").upsert(list.slice(i, i + 500), { onConflict: "brand_id,day,engine,named" });
    if (error) throw new Error(error.message);
  }
  // Slack alerts and webhooks (Zapier) for the day's result. Never blocks the numbers.
  await afterDaily(db, run.workspace_id, run.brand_id, day).catch((e) => console.error("Daily alerts failed:", e instanceof Error ? e.message : e));
  await queueGraph(run.brand_id, run.workspace_id, runId).catch((e) => console.error("Knowledge graph not queued:", e instanceof Error ? e.message : e));
  await finish(job.id);
}

// ─────────────── brief and plan: long AI work, off the web server ───────────────
async function giveBack(db: SupabaseClient, ws: string | null, metric: string, period: string | undefined) {
  if (ws && period) await db.rpc("give_back", { p_ws: ws, p_metric: metric, p_period: period, p_n: 1 });
}

export async function brief(db: SupabaseClient, job: Job) {
  const { itemId, period, tasks, fromPack, userId } = job.payload as { itemId: string; period?: string; tasks?: number; fromPack?: number; userId?: string };
  await runBrief(db, itemId);
  // A brief that failed hands its tasks back.
  const { data } = await db.from("calendar_items").select("brief_status, brief_error, keyword, volume, difficulty, stage, brief, site_id").eq("id", itemId).maybeSingle();
  // Someone who pressed Stop already knows, so only real endings get an email.
  if (job.workspace_id && (data?.brief_status === "done" || (data?.brief_status === "failed" && data.brief_error !== "Stopped."))) {
    const ok = data.brief_status === "done";
    const doc = (data.brief as Brief | null)?.brief;
    const url = `${process.env.APP_URL?.trim().replace(/\/+$/, "") || "https://app.arrowsterr.com"}${pieceHref(itemId)}`;
    await emailJob(db, job.workspace_id, userId, (footer) =>
      briefEmail(
        {
          ok,
          keyword: data.keyword,
          volume: data.volume,
          difficulty: data.difficulty,
          stage: data.stage,
          outline: (doc?.outline ?? []).map((o) => o.h2).filter(Boolean),
          terms: doc?.terms?.length ?? 0,
          questions: doc?.questions?.length ?? 0,
          error: data.brief_error,
          tasks: ok || !period ? 0 : (tasks ?? 75), // the same count given back below
          url,
        },
        footer,
      ),
    ).catch((e) => console.error("Brief email failed:", e instanceof Error ? e.message : e));
  }
  if (data?.brief_status === "done" && job.workspace_id) {
    const { data: site } = await db.from("sites").select("brand_id").eq("id", data.site_id).maybeSingle();
    await dispatch(db, job.workspace_id, "brief.ready", { ...(await eventBrandOf(db, (site as { brand_id: string | null } | null)?.brand_id)), keyword: data.keyword, item_id: itemId, url: `${process.env.APP_URL?.trim().replace(/\/+$/, "") || "https://app.arrowsterr.com"}${pieceHref(itemId)}` }).catch(() => {});
  }
  if (data?.brief_status === "failed" && job.workspace_id && period) {
    const n = tasks ?? 75;
    const { error } = await db.rpc("give_back_tasks", { p_ws: job.workspace_id, p_period: period, p_plan_n: n - (fromPack ?? 0), p_pack_n: fromPack ?? 0 });
    if (error) await giveBack(db, job.workspace_id, "tasks", period);
  }
  await finish(job.id);
}

export async function plan(db: SupabaseClient, job: Job) {
  const { runId, site, period } = job.payload as { runId: string; site: { id: string; domain: string; name: string; profile: Profile; brief?: PlanBrief }; period?: string };
  await runAgent(db, runId, site);
  const { data } = await db.from("keyword_runs").select("status, error, created_by, result").eq("id", runId).maybeSingle();
  if (data?.status === "failed") await giveBack(db, job.workspace_id, "plans", period);
  if (job.workspace_id && (data?.status === "done" || (data?.status === "failed" && data.error !== "Stopped."))) {
    const ok = data.status === "done";
    const result = (data.result ?? {}) as AgentResult;
    const pages = [
      ...(result.groups ?? []).map((g) => ({ keyword: g.primary, volume: g.volume, stage: g.stage })),
      ...(result.updates ?? []).map((u) => ({ keyword: u.page.replace(/^https?:\/\/[^/]+/, "") || u.page, volume: u.volume ?? 0, stage: u.stage, update: true })),
    ];
    const url = `${process.env.APP_URL?.trim().replace(/\/+$/, "") || "https://app.arrowsterr.com"}${CONTENT_SLUGS.plan}`;
    await emailJob(db, job.workspace_id, data.created_by, (footer) => planEmail({ ok, site: site.domain, pages, error: data.error, url }, footer)).catch((e) =>
      console.error("Plan email failed:", e instanceof Error ? e.message : e),
    );
  }
  await finish(job.id);
}

// ─────────────── Zippie: change sets ───────────────

// Perception was removed: its jobs still in the queue just finish.
const retired = async (_db: SupabaseClient, job: Job) => finish(job.id);
export const perception = retired;
export const perception_probe = retired;

// Link Building was removed: link checks still in the queue just finish.
export async function link_check(_db: SupabaseClient, job: Job) {
  await finish(job.id);
}

export async function play(db: SupabaseClient, job: Job) {
  await preparePlay(db, (job.payload as { setId: string }).setId);
  await finish(job.id);
}

export async function apply(db: SupabaseClient, job: Job) {
  const { setId, undo } = job.payload as { setId: string; undo?: boolean };
  await (undo ? undoSet(db, setId) : applySet(db, setId));
  await finish(job.id);
}

// ─────────────── article research: steps 1 to 3 of an article (docs/content-v2.md) ───────────────
// Search results and AI answers here; the Fly worker reads the pages. The job waits until 5 or more are read.
export const article_research = articleResearchJob;

// ─────────────── Agentic Writer: the brief and the draft (supabase/050_agentic_writer.sql) ───────────────
export const writer_brief = writerBriefJob;
export const writer_draft = writerDraftJob;
// ─────────────── agent_run: one job-turn of the visual agent on an article (visuals/server.ts) ───────────────
export const agent_run = agentRunJob;
// ─────────────── wp_publish: publish a scheduled article on its date (wpSync.ts) ───────────────
// Idempotent: it updates the article's one post, never makes a second.
export const wp_publish = wpPublishJob;

// ─────────────── cms_publish: put a scheduled article live on Webflow, Framer and the rest (cmsSchedule.ts) ───────────────
export { cmsPublishJob as cms_publish } from "../cmsScheduleServer";

// ─────────────── clean_brands: take questions and steps out of a brand's saved answers ───────────────

const CHECK_MODEL = () => process.env.EXTRACT_MODEL || "claude-haiku-5-5";
const CHECK_SCHEMA = {
  type: "object",
  properties: { items: { type: "array", items: { type: "object", properties: { name: { type: "string" }, brand: { type: "boolean" } }, required: ["name", "brand"], additionalProperties: false } } },
  required: ["items"],
  additionalProperties: false,
};

/**
 * Every name a brand's saved answers count as a brand is checked once: by the rules in brandNames.ts, then by Claude
 * Haiku in batches. Names that aren't brands leave the saved runs (the rest move up a place) and the daily numbers.
 */
export async function clean_brands(db: SupabaseClient, job: Job) {
  const { brandId } = job.payload as { brandId: string };
  const { data: brand } = await db.from("brands").select("name, prompts").eq("id", brandId).maybeSingle();
  if (!brand) return finish(job.id);
  const own = String(brand.name ?? "");
  const PAGE = 100;

  // 1. Every name in the saved answers, once.
  const names = new Map<string, string>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("runs").select("chats").eq("brand_id", brandId).order("at").range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) for (const c of (r.chats ?? []) as Chat[]) for (const b of c.brands ?? []) if (b.name && b.name.toLowerCase() !== own.toLowerCase()) names.set(b.name.toLowerCase(), b.name);
    if (!data || data.length < PAGE) break;
  }

  // 2. The rules first, then Claude for the names they let through.
  const drop = new Set([...names.entries()].filter(([, n]) => notBrand(n)).map(([k]) => k));
  const ask = [...names.entries()].filter(([k]) => !drop.has(k)).map(([, n]) => n);
  const topic = ((brand.prompts as string[] | null) ?? []).slice(0, 5).join(" | ");
  for (let i = 0; i < ask.length; i += 150) {
    const batch = ask.slice(i, i + 150);
    const res = await askJson<{ items?: { name: string; brand: boolean }[] }>(
      `These names were taken from AI answers to questions like: ${topic || "(not given)"}.\n\nA brand is the name of a company, product, app, service, agency or organization. Questions, steps, tips, features, criteria, categories, generic phrases, headings and job titles are never brands.\n\nFor each name, say whether it is a brand. Return every name exactly as given.\n\n${JSON.stringify(batch)}`,
      CHECK_SCHEMA,
      { model: CHECK_MODEL(), maxTokens: 8000, effort: "low" },
    );
    for (const it of res.items ?? []) if (it && it.brand === false && typeof it.name === "string") drop.add(it.name.trim().toLowerCase());
  }

  // 3. Rewrite the runs that held one, and remove those names from the daily numbers.
  if (drop.size) {
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await db.from("runs").select("id, status, chats").eq("brand_id", brandId).order("at").range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      for (const r of data ?? []) {
        // A run still taking answers is left alone, so a chat added meanwhile is never written over. Its new chats are
        // already checked, and the older ones are tidied wherever runs are read.
        if (r.status === "running") continue;
        const chats = (r.chats ?? []) as Chat[];
        let changed = false;
        const next = chats.map((c) => {
          const kept = cleanMentions((c.brands ?? []).filter((b) => b.name.toLowerCase() === own.toLowerCase() || !drop.has(b.name.toLowerCase())), [own]);
          if (kept.length === (c.brands ?? []).length) return c;
          changed = true;
          const quote = c.quote && drop.has(c.quote.brand.toLowerCase()) ? null : c.quote;
          return { ...c, brands: kept, quote };
        });
        if (changed) {
          const { error: e } = await db.from("runs").update({ chats: next }).eq("id", r.id);
          if (e) throw new Error(e.message);
        }
      }
      if (!data || data.length < PAGE) break;
    }
    const gone = [...drop].map((k) => names.get(k)).filter((n): n is string => Boolean(n));
    for (let i = 0; i < gone.length; i += 200) {
      const { error } = await db.from("daily_metrics").delete().eq("brand_id", brandId).in("named", gone.slice(i, i + 200));
      if (error) throw new Error(error.message);
    }
  }
  console.log(`Brand check for ${brandId}: ${names.size} names, ${drop.size} weren't brands.`);
  await db.from("brands").update({ brands_checked: BRAND_CHECK_VERSION }).eq("id", brandId);
  await finish(job.id);
}


// ─────────────── AI Shopping: which brands get it, and each catalog's daily sync (shopServer.ts) ───────────────
export { shopDetectJob as shop_detect, shopCatalogSyncJob as shop_catalog_sync } from "../shopServer";
export { shopMatchJob as shop_match, shopLookupJob as shop_lookup } from "../shopMatchServer";
export { shopRunsPostJob as shop_runs_post, shopRunsCollectJob as shop_runs_collect } from "../shopRunsServer";
export { analyticsSyncJob as analytics_sync } from "../seoAnalyticsServer";
export { draftSyncJob as draft_sync } from "../draftImport";
