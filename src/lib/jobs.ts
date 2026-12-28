import "server-only";
import { adminClient } from "./serverAuth";

// The job queue (supabase/016_queue.sql). Routes add jobs; workers claim and run them.

export type JobKind = "schedule" | "check" | "brief" | "plan" | "rollup" | "play" | "apply" | "report_pdf" | "report_send" | "article_research" | "writer_brief" | "writer_draft" | "wp_publish" | "cms_publish" | "clean_brands" | "perception" | "perception_probe" | "link_check" | "shop_detect" | "shop_catalog_sync" | "shop_match" | "shop_lookup" | "shop_runs_post" | "shop_runs_collect" | "analytics_sync" | "draft_sync" | "agent_run" | "zippie_task" | "graph";
/** Jobs the app's own worker runs. report_pdf runs on the PDF worker (scripts/worker.mjs with a browser), never here. */
export type WebJobKind = Exclude<JobKind, "report_pdf">;
export type Job = { id: number; kind: JobKind; key: string | null; workspace_id: string | null; payload: Record<string, unknown>; attempts: number; max_attempts: number };

const db = () => {
  const c = adminClient();
  if (!c) throw new Error("Add SUPABASE_SECRET_KEY to the server's settings.");
  return c;
};

/**
 * True when the queue tables exist, so routes can fall back to running work inline before the migration.
 * Only a missing table means no. Any other error is a hiccup: the queue is there, and the call that uses it reports the error.
 */
let ready = false;
export async function queueReady() {
  if (ready) return true;
  const c = adminClient();
  if (!c) return false;
  const { error } = await c.from("jobs").select("id").limit(1);
  ready = !error;
  return !error || !["42P01", "PGRST205"].includes(error.code);
}

export async function enqueue(kind: JobKind, payload: Record<string, unknown>, opts: { workspaceId?: string | null; key?: string; runAt?: Date; maxAttempts?: number } = {}) {
  const { data, error } = await db().rpc("enqueue_job", {
    p_kind: kind,
    p_payload: payload,
    p_workspace: opts.workspaceId ?? null,
    p_key: opts.key ?? null,
    p_run_at: (opts.runAt ?? new Date()).toISOString(),
    p_max_attempts: opts.maxAttempts ?? 6,
  });
  if (error) throw new Error(`Queue: ${error.message}`);
  return data as number | null;
}

/** Add many jobs at once (a daily run's checks). Duplicate keys are skipped. */
export async function enqueueMany(rows: { kind: JobKind; payload: Record<string, unknown>; workspace_id?: string | null; key?: string; run_at?: string }[]) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db()
      .from("jobs")
      .upsert(rows.slice(i, i + 500).map((r) => ({ ...r, workspace_id: r.workspace_id ?? null })), { onConflict: "key", ignoreDuplicates: true });
    if (error) throw new Error(`Queue: ${error.message}`);
  }
}

/** Save a job's new state, trying again for a few seconds when the database has a hiccup, and never past `withinMs`. */
async function save(fn: "finish_job" | "retry_job", args: Record<string, unknown>, withinMs = Infinity) {
  const start = Date.now();
  for (let wait = 500; ; wait *= 2) {
    const { error } = await db().rpc(fn, args);
    if (!error) return;
    if (wait > 2000 || Date.now() - start + wait >= withinMs) throw new Error(`Queue: ${error.message}`);
    await new Promise((r) => setTimeout(r, wait));
  }
}

/** Jobs that are done but couldn't be saved as done. claim() saves them first, so they don't come back and run again. */
const unsaved = new Set<number>();

export async function claim(worker: string, limit: number, kinds?: JobKind[], leaseSeconds = 300): Promise<Job[]> {
  for (const id of unsaved) {
    const { error } = await db().rpc("finish_job", { p_id: id });
    if (error) throw new Error(`Queue: ${error.message}`);
    unsaved.delete(id);
  }
  const { data, error } = await db().rpc("claim_jobs", { p_worker: worker, p_limit: limit, p_lease_seconds: leaseSeconds, p_kinds: kinds ?? null });
  if (error) throw new Error(`Queue: ${error.message}`);
  return (data ?? []) as Job[];
}

/** Mark a job done. It never throws: the work is over, and an error here would make the worker run it again. */
export async function finish(id: number) {
  try {
    await save("finish_job", { p_id: id });
  } catch (e) {
    unsaved.add(id);
    console.error(`Job ${id} is done but wasn't saved as done:`, e instanceof Error ? e.message : e);
  }
}

/**
 * Run again later. count = false means waiting on something, which does not use up an attempt. Throws when it can't be saved.
 * It stops trying before the job's new time, when another worker may already have it.
 */
export async function retry(id: number, error: string, seconds: number, opts: { payload?: Record<string, unknown>; count?: boolean } = {}) {
  const wait = Math.max(1, Math.round(seconds));
  await save("retry_job", { p_id: id, p_error: error.slice(0, 1000), p_seconds: wait, p_payload: opts.payload ?? null, p_count: opts.count ?? true }, wait * 1000);
}

export const prune = async () => void (await db().rpc("prune_jobs"));

// Calls per minute each provider may take, across every worker. Set RATE_<NAME> on the server to change one.
const RATES: Record<string, number> = { anthropic: 300, openai: 300, gemini: 300, perplexity: 120, dataforseo: 1500 };

/** True when this call fits under the provider's per-minute limit. Fails open if the limiter is missing. */
export async function rateOk(provider: string, n = 1) {
  const limit = Number(process.env[`RATE_${provider.toUpperCase()}`]) || RATES[provider] || 120;
  const { data, error } = await db().rpc("take_rate", { p_key: provider, p_per_minute: limit, p_n: n });
  return error ? true : Boolean(data);
}
