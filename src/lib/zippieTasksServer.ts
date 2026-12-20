import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { answer } from "./ask";
import { take } from "./entitlements";
import { enqueue, finish, type Job } from "./jobs";
import { TASK_COST } from "./plans";
import { insertThread } from "./writingChatsServer";
import { dueTasks, runTitle, type ZippieTask } from "./zippieTasks";

// Zippie's scheduled tasks (src/lib/zippieTasks.ts, supabase/113_zippie_tasks.sql). The worker's schedule tick queues
// one zippie_task job for each task that's due, and the job runs it: a new chat, answered by Zippie as the person
// who made the task, with their role. Run now in the browser streams in the chat instead (api/ask, send with taskId).

export const TASK_COLS = "id, name, prompt, skill, repeat, weekday, monthday, hour, timezone, active, created_by, next_run_at, last_run_at, last_status, last_error, last_thread_id, created_at";
const EDITORS = ["owner", "admin", "editor"];

/** Before 113_zippie_tasks.sql there is no table: the scheduler does nothing and the page says so. */
export const before113 = (e: { message: string } | null) => Boolean(e && /zippie_tasks|task_id/.test(e.message));

/** From the schedule tick: one job for each task due by now, then move each task on to its next time. */
export async function queueZippieTasks(db: SupabaseClient, now = Date.now()) {
  const { data, error } = await db.from("zippie_tasks").select(`workspace_id, ${TASK_COLS}`).eq("active", true).lte("next_run_at", new Date(now).toISOString()).order("next_run_at").limit(200);
  if (error) {
    if (before113(error)) return 0;
    throw new Error(error.message);
  }
  let queued = 0;
  for (const w of dueTasks((data ?? []) as (ZippieTask & { workspace_id: string })[], now)) {
    // The job's key holds the due time, so a second tick before the move below can't run it twice.
    await enqueue("zippie_task", { taskId: w.task.id, dueAt: w.dueAt }, { workspaceId: w.task.workspace_id, key: `ztask:${w.task.id}:${w.dueAt}`, maxAttempts: 1 });
    await db.from("zippie_tasks").update({ next_run_at: w.next }).eq("id", w.task.id).eq("next_run_at", w.dueAt);
    queued++;
  }
  return queued;
}

/** The worker's zippie_task job. A run is never retried: a half-finished chat stays as it is, with the reason. */
export async function zippieTask(db: SupabaseClient, job: Job) {
  const id = String(job.payload.taskId ?? "");
  const { data } = await db.from("zippie_tasks").select(`workspace_id, ${TASK_COLS}`).eq("id", id).maybeSingle();
  const task = data as (ZippieTask & { workspace_id: string }) | null;
  if (task?.active) await runTask(db, task.workspace_id, task);
  await finish(job.id);
}

const mark = (db: SupabaseClient, id: string, patch: { last_status: "done" | "failed"; last_error: string | null; last_thread_id?: string | null }) =>
  db.from("zippie_tasks").update({ ...patch, last_run_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id);

async function runTask(db: SupabaseClient, ws: string, task: ZippieTask) {
  const by = task.created_by;
  const { data: member } = by ? await db.from("workspace_members").select("role").eq("workspace_id", ws).eq("user_id", by).maybeSingle() : { data: null };
  // The person who made it left the workspace: the task stops until someone else saves it again.
  if (!by || !member) {
    await db.from("zippie_tasks").update({ active: false, next_run_at: null }).eq("id", task.id);
    return void (await mark(db, task.id, { last_status: "failed", last_error: "The person who made this automation left the workspace, so its schedule is paused. Save it again to take it over." }));
  }
  if (!process.env.ANTHROPIC_API_KEY) return void (await mark(db, task.id, { last_status: "failed", last_error: "Zippie isn't set up on the server yet." }));
  const took = await take(ws, "tasks", TASK_COST.ai, { refundIfFree: false });
  if (!took.ok) {
    const why = ((await took.response.json().catch(() => ({}))) as { error?: string }).error;
    return void (await mark(db, task.id, { last_status: "failed", last_error: why ?? "This workspace is out of tasks for now." }));
  }
  const { data: t, error } = await insertThread(db, { workspace_id: ws, title: runTitle(task.name, Date.now(), task.timezone), created_by: by, project_id: null, kind: null });
  if (error || !t) return void (await mark(db, task.id, { last_status: "failed", last_error: "Zippie couldn't start a chat for this run." }));
  const thread = (t as { id: string }).id;
  await db.from("ask_threads").update({ task_id: task.id }).eq("id", thread);
  let failed: string | null = null;
  // Nobody is watching a scheduled run, so the stream goes nowhere; the chat keeps every word.
  await answer({ db, ws, userId: by, canEdit: EDITORS.includes(String((member as { role: string }).role)), threadId: thread }, task.prompt, (e) => {
    if (e.type === "error") failed = e.error;
  }, task.skill).catch((e) => {
    failed = e instanceof Error ? e.message : String(e);
    console.error("Zippie task failed:", task.id, failed);
  });
  await mark(db, task.id, failed ? { last_status: "failed", last_error: "Zippie couldn't finish this run. The chat shows how far it got.", last_thread_id: thread } : { last_status: "done", last_error: null, last_thread_id: thread });
}
