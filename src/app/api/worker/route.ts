import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allowed } from "@/lib/cronAuth";
import { claim, enqueue, prune, queueReady, retry, type Job, type WebJobKind } from "@/lib/jobs";
import { metered } from "@/lib/meter";
import { sealOldSites } from "@/lib/cmsSecrets";
import { sendNudges } from "@/lib/nudges";
import { sendWeekly } from "@/lib/notify";
import { graph } from "@/lib/graphServer";
import { adminClient } from "@/lib/serverAuth";
import { reportSend } from "@/lib/scheduleServer";
import { closeStaleRuns } from "@/lib/visuals/server";
import { zippieTask } from "@/lib/zippieTasksServer";
import { apply, article_research, brief, check, clean_brands, link_check, perception, perception_probe, plan, play, rollup, schedule, writer_brief, writer_draft, wp_publish, cms_publish, shop_detect, shop_catalog_sync, shop_match, shop_lookup, shop_runs_post, shop_runs_collect, analytics_sync, draft_sync, agent_run } from "@/lib/worker/handlers";
import { errorResponse } from "@/lib/errorsServer";
import { rawText } from "@/lib/errors";
import { NOT_READY } from "@/lib/errors";

// One worker tick. scripts/worker.mjs calls this over and over.
// Each tick queues the scheduler for this 10-minute window, then claims a batch of jobs and runs them a few at a time.

export const maxDuration = 300;

const HANDLERS: Record<WebJobKind, (db: SupabaseClient, job: Job) => Promise<void>> = { schedule, check, brief, plan, rollup, play, apply, report_send: reportSend, article_research, writer_brief, writer_draft, wp_publish, cms_publish, clean_brands, perception, perception_probe, link_check, shop_detect, shop_catalog_sync, shop_match, shop_lookup, shop_runs_post, shop_runs_collect, analytics_sync, draft_sync, agent_run, zippie_task: zippieTask, graph };
const ACTION: Record<WebJobKind, string> = { schedule: "daily check", check: "daily check", brief: "content brief", plan: "content plan", rollup: "daily numbers", play: "ask arrowsterr", apply: "ask arrowsterr apply", report_send: "scheduled report", article_research: "article research", writer_brief: "writer brief", writer_draft: "writer draft", wp_publish: "publish to wordpress", cms_publish: "scheduled publish", clean_brands: "brand check", perception: "perception", perception_probe: "perception questions", link_check: "link check", shop_detect: "ai shopping check", shop_catalog_sync: "catalog sync", shop_match: "product matching", shop_lookup: "google product lookup", shop_runs_post: "shopping runs", shop_runs_collect: "shopping answers", analytics_sync: "analytics sync", draft_sync: "drafts folder sync", agent_run: "add visuals", zippie_task: "zippie scheduled task", graph: "knowledge graph" };
const WORKER = `web-${randomUUID().slice(0, 8)}`;
const KINDS = Object.keys(HANDLERS) as WebJobKind[];
const CONCURRENCY = Math.max(1, Number(process.env.WORKER_CONCURRENCY) || 8);

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

export async function POST(request: Request) {
  if (!allowed(request)) return Response.json({ error: "Wrong or missing CRON_SECRET." }, { status: 401 });
  const db = adminClient();
  if (!db) return Response.json({ error: "Add SUPABASE_SECRET_KEY to the server's settings." }, { status: 500 });
  if (!(await queueReady())) return Response.json({ error: NOT_READY }, { status: 500 });

  const url = new URL(request.url);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit")) || 20));
  try {
    const window = Math.floor(Date.now() / 600_000);
    await enqueue("schedule", {}, { key: `schedule:${window}`, maxAttempts: 2 });
    if (window % 36 === 0) await prune();
    // About once an hour: emails for tasks running low and trials ending, site keys saved before they were encrypted, and visuals runs that lost their job.
    if (window % 6 === 0) {
      await sealOldSites(db).catch((e) => console.error("Encrypting saved site keys failed:", e instanceof Error ? e.message : e));
      await sendNudges(db).catch((e) => console.error("Nudges failed:", e instanceof Error ? e.message : e));
      await sendWeekly(db).catch((e) => console.error("Weekly emails failed:", e instanceof Error ? e.message : e));
      await closeStaleRuns(db).catch((e) => console.error("Closing stale visuals runs failed:", e instanceof Error ? e.message : e));
    }

    // A 15-minute lease: a brief or a plan can take several minutes, and must not be picked up twice.
    // Only the kinds this worker can run: PDFs wait for the PDF worker.
    const jobs = await claim(WORKER, limit, KINDS, 900);
    const done: Record<string, number> = {};
    let failed = 0;
    await pool(jobs, CONCURRENCY, async (job) => {
      try {
        await metered(job.workspace_id, ACTION[job.kind as WebJobKind] ?? job.kind, () => HANDLERS[job.kind as WebJobKind](db, job), job.payload);
        done[job.kind] = (done[job.kind] ?? 0) + 1;
      } catch (e) {
        failed++;
        const message = rawText(e); // kept raw on the job for the logs; the Jobs screen shows friendly words
        console.error(`Job ${job.id} (${job.kind}) failed:`, message);
        await retry(job.id, message, Math.min(3600, 30 * 2 ** job.attempts)).catch((err) => console.error(`Job ${job.id} (${job.kind}) couldn't be put back:`, rawText(err)));
      }
    });
    return Response.json({ claimed: jobs.length, done, failed, idle: !jobs.length });
  } catch (e) {
    return errorResponse(e, "api/worker");
  }
}
