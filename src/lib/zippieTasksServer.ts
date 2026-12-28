import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { answer } from "./ask";
import { sendBuilt } from "./email";
import { appUrl } from "./emailKit";
import { take } from "./entitlements";
import { chargeTo } from "./meter";
import type { EventName } from "./integrationTypes";
import { enqueue, finish, type Job } from "./jobs";
import { automationEmail } from "./journeyEmails";
import { namesOf } from "./notify";
import { TASK_COST } from "./plans";
import { insertThread } from "./writingChatsServer";
import { cleanAutomation, dueTasks, eventBrand, eventNote, listening, MAX_TASKS, newStep, nextTaskRun, runProblem, runTitle, stepLine, stepsOf, waitUntil, type AutomationRun, type RunLog, type Step, type ZippieTask } from "./zippieTasks";

// Automations (src/lib/zippieTasks.ts, supabase/113_zippie_tasks.sql and 114_automations.sql).
//   Start: Run in the app (api/zippie-tasks), the schedule tick (queueZippieTasks) or an app event (fireAutomations,
//          called from dispatch in integrations.ts). Each start is a row in automation_runs and a zippie_task job.
//   Steps: each zippie_task job does one step, then queues the next. A Wait step queues the next one for later.
// Zippie answers as the person who made the automation, with their role, in one chat per run.

export const TASK_COLS = "id, name, prompt, skill, trigger, event, brand_id, steps, repeat, weekday, monthday, hour, timezone, active, created_by, next_run_at, last_run_at, last_status, last_error, last_thread_id, created_at";
export const RUN_COLS = "id, task_id, thread_id, status, step, started_by, event, resume_at, error, log, created_at, updated_at";
const EDITORS = ["owner", "admin", "editor"];

/** Before 113 and 114 have run there is no table, or no steps yet: the scheduler does nothing and the page says so. */
export const beforeAutomations = (e: { message: string } | null) => Boolean(e && /zippie_tasks|automation_runs|task_id|steps|trigger|brand_id/.test(e.message));

type Task = ZippieTask & { workspace_id: string };
type Run = AutomationRun & { workspace_id: string; payload: Record<string, unknown> | null; steps: Step[]; created_by: string | null };

const jobKey = (runId: string, step: number) => `arun:${runId}:${step}`;

/** Save a new automation, turned off, with one empty Ask Zippie step unless given steps. Returns it, or why it can't be saved. */
export async function createAutomation(db: SupabaseClient, ws: string, userId: string, input: unknown): Promise<{ task: ZippieTask } | { error: string; status: number }> {
  const { count } = await db.from("zippie_tasks").select("id", { count: "exact", head: true }).eq("workspace_id", ws);
  if ((count ?? 0) >= MAX_TASKS) return { error: `A workspace can keep ${MAX_TASKS} automations. Delete one you no longer need to make room.`, status: 429 };
  const clean = cleanAutomation(input);
  if ("error" in clean) return { error: clean.error, status: 400 };
  const v = clean.value;
  if (!v.steps.length) v.steps = [newStep("ask")];
  const { data, error } = await db.from("zippie_tasks").insert({ ...v, prompt: "", active: false, next_run_at: null, workspace_id: ws, created_by: userId }).select(TASK_COLS).single();
  if (error) throw error;
  return { task: data as ZippieTask };
}

/** Turn an automation on (it must be ready) or off. Turning it on makes it yours: it runs as the person who turned it on. */
export async function turnAutomation(db: SupabaseClient, task: ZippieTask, userId: string, on: boolean): Promise<{ task: ZippieTask } | { error: string; status: number }> {
  if (on) {
    if (task.trigger === "manual") return { error: "This one runs when you press Run, so there's nothing to turn on. Pick a schedule or an event to run it on its own.", status: 400 };
    const problem = runProblem(task);
    if (problem) return { error: problem, status: 400 };
  }
  const patch = on ? { active: true, created_by: userId, next_run_at: nextTaskRun(task, Date.now())?.toISOString() ?? null } : { active: false, next_run_at: null };
  const { data, error } = await db.from("zippie_tasks").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", task.id).select(TASK_COLS).single();
  if (error) throw error;
  return { task: data as ZippieTask };
}

/** Start one run of an automation. Returns the run, or why it can't start. */
export async function startRun(db: SupabaseClient, task: Task, by: AutomationRun["started_by"], opts: { event?: EventName; payload?: Record<string, unknown>; userId?: string | null } = {}): Promise<{ run: AutomationRun } | { error: string }> {
  const steps = stepsOf(task);
  const problem = runProblem({ ...task, steps });
  if (problem) return { error: problem };
  const { data, error } = await db
    .from("automation_runs")
    .insert({ task_id: task.id, workspace_id: task.workspace_id, started_by: by, event: opts.event ?? null, payload: opts.payload ?? null, steps, created_by: opts.userId ?? task.created_by })
    .select(RUN_COLS)
    .single();
  if (error || !data) return { error: beforeAutomations(error) ? "Automations are still being set up. Try again in a few minutes." : "Couldn't start this run." };
  const run = data as AutomationRun;
  await enqueue("zippie_task", { runId: run.id }, { workspaceId: task.workspace_id, key: jobKey(run.id, 0), maxAttempts: 1 });
  return { run };
}

/** From the schedule tick: start each scheduled automation that's due, then move it on to its next time. */
export async function queueZippieTasks(db: SupabaseClient, now = Date.now()) {
  const { data, error } = await db.from("zippie_tasks").select(`workspace_id, ${TASK_COLS}`).eq("active", true).eq("trigger", "schedule").lte("next_run_at", new Date(now).toISOString()).order("next_run_at").limit(200);
  if (error) {
    if (beforeAutomations(error)) return 0;
    throw new Error(error.message);
  }
  let started = 0;
  for (const w of dueTasks((data ?? []) as Task[], now)) {
    // Move it on first, and only start a run when this tick is the one that moved it: two ticks never start it twice.
    const { data: moved } = await db.from("zippie_tasks").update({ next_run_at: w.next }).eq("id", w.task.id).eq("next_run_at", w.dueAt).select("id");
    if (!moved?.length) continue;
    const r = await startRun(db, w.task, "schedule");
    if ("error" in r) await mark(db, w.task.id, { last_status: "failed", last_error: r.error });
    else started++;
  }
  return started;
}

/** An app event happened (integrations.ts dispatch): start every automation listening for it. Never throws. */
export async function fireAutomations(db: SupabaseClient, ws: string, event: EventName, payload: Record<string, unknown>) {
  try {
    const { data, error } = await db.from("zippie_tasks").select(`workspace_id, ${TASK_COLS}`).eq("workspace_id", ws).eq("active", true).eq("trigger", "event").eq("event", event).limit(MAX_EVENT_RUNS);
    if (error) return;
    for (const t of listening((data ?? []) as Task[], event, payload)) await startRun(db, t, "event", { event, payload });
  } catch (e) {
    console.error("Automations for an event failed:", event, e instanceof Error ? e.message : e);
  }
}
const MAX_EVENT_RUNS = 25;

const mark = (db: SupabaseClient, id: string, patch: { last_status: "done" | "failed"; last_error: string | null; last_thread_id?: string | null }) =>
  db.from("zippie_tasks").update({ ...patch, last_run_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id);

/** The worker's zippie_task job: do the run's next step, then queue the one after. A step is never retried. */
export async function zippieTask(db: SupabaseClient, job: Job) {
  try {
    const { data: r } = await db.from("automation_runs").select(`${RUN_COLS}, workspace_id, payload, steps, created_by`).eq("id", String(job.payload.runId ?? "")).maybeSingle();
    const run = r as Run | null;
    if (!run || run.status === "done" || run.status === "failed") return;
    const { data: t } = await db.from("zippie_tasks").select(`workspace_id, ${TASK_COLS}`).eq("id", run.task_id).maybeSingle();
    if (t) await step(db, run, t as Task);
  } finally {
    await finish(job.id);
  }
}

async function step(db: SupabaseClient, run: Run, task: Task) {
  const i = run.step;
  const s = run.steps[i];
  const log = (ok: boolean, note: string): RunLog[] => [...(run.log ?? []), { step: i, ok, note, at: new Date().toISOString() }];
  const end = async (status: "done" | "failed", entries: RunLog[], error: string | null = null) => {
    await db.from("automation_runs").update({ status, error, log: entries, step: status === "done" ? run.steps.length : i, resume_at: null, updated_at: new Date().toISOString() }).eq("id", run.id);
    await mark(db, task.id, { last_status: status, last_error: error, last_thread_id: run.thread_id });
  };
  if (!s) return end("done", run.log ?? []);

  // It runs as the person who made the automation, or who pressed Run. Someone who left can't run anything.
  const by = run.created_by ?? task.created_by;
  const { data: member } = by ? await db.from("workspace_members").select("role").eq("workspace_id", run.workspace_id).eq("user_id", by).maybeSingle() : { data: null };
  if (!by || !member) {
    await db.from("zippie_tasks").update({ active: false, next_run_at: null }).eq("id", task.id);
    return end("failed", log(false, "Stopped"), "The person who made this automation left the workspace, so it's turned off. Turn it on again to take it over.");
  }
  await db.from("automation_runs").update({ status: "running", updated_at: new Date().toISOString() }).eq("id", run.id);

  let result: { ok: boolean; note: string; fatal?: string } = { ok: true, note: stepLine(s) };
  if (s.type === "ask") result = await ask(db, run, task, s, by, EDITORS.includes(String((member as { role: string }).role)));
  else if (s.type === "email") result = await email(db, run, task, s, by);
  else if (s.type === "chat") result = await chat(db, run, task);
  else if (s.type === "wait") {
    const until = waitUntil(s, Date.now());
    await db.from("automation_runs").update({ status: "waiting", step: i + 1, resume_at: until.toISOString(), log: log(true, stepLine(s)), updated_at: new Date().toISOString() }).eq("id", run.id);
    await enqueue("zippie_task", { runId: run.id }, { workspaceId: run.workspace_id, key: jobKey(run.id, i + 1), runAt: until, maxAttempts: 1 });
    return;
  }
  if (result.fatal) return end("failed", log(false, result.note), result.fatal);
  const entries = log(result.ok, result.note);
  if (i + 1 >= run.steps.length) return end("done", entries);
  await db.from("automation_runs").update({ status: "running", step: i + 1, log: entries, thread_id: run.thread_id, updated_at: new Date().toISOString() }).eq("id", run.id);
  await enqueue("zippie_task", { runId: run.id }, { workspaceId: run.workspace_id, key: jobKey(run.id, i + 1), maxAttempts: 1 });
}

/** The brand a run is about: the automation's own, else the one its event names. Null: every brand. */
async function runBrand(db: SupabaseClient, run: Run, task: Task) {
  const { eventBrandOf } = await import("./integrations");
  return (await eventBrandOf(db, task.brand_id ?? eventBrand(run.payload ?? {}))).brand ?? null;
}

/** Ask Zippie: in the run's chat, made at the first one. The event's details go with the first question. */
async function ask(db: SupabaseClient, run: Run, task: Task, s: Extract<Step, { type: "ask" }>, by: string, canEdit: boolean) {
  if (!process.env.ANTHROPIC_API_KEY) return { ok: false, note: stepLine(s), fatal: "Zippie isn't set up on the server yet." };
  const brand = await runBrand(db, run, task);
  chargeTo(brand?.id ?? null);
  const took = await take(run.workspace_id, "tasks", TASK_COST.ai, { refundIfFree: false });
  if (!took.ok) {
    const why = ((await took.response.json().catch(() => ({}))) as { error?: string }).error;
    return { ok: false, note: stepLine(s), fatal: why ?? "This workspace is out of tasks for now." };
  }
  const first = !run.thread_id;
  if (first) {
    const { data: t, error } = await insertThread(db, { workspace_id: run.workspace_id, title: runTitle(task.name, Date.now(), task.timezone), created_by: by, project_id: null, kind: null, brand_id: brand?.id ?? null });
    if (error || !t) {
      await took.giveBack();
      return { ok: false, note: stepLine(s), fatal: "Zippie couldn't start a chat for this run." };
    }
    run.thread_id = (t as { id: string }).id;
    await db.from("ask_threads").update({ task_id: task.id }).eq("id", run.thread_id);
    await db.from("automation_runs").update({ thread_id: run.thread_id }).eq("id", run.id);
  }
  const message = first && run.event && run.payload ? `${s.prompt}\n\n${eventNote(run.event as EventName, run.payload)}` : s.prompt;
  let failed: string | null = null;
  // Nobody is watching, so the stream goes nowhere; the chat keeps every word.
  await answer({ db, ws: run.workspace_id, userId: by, canEdit, threadId: run.thread_id!, where: brand ? { brand: brand.name, brandId: brand.id, page: "" } : null, unattended: true }, message, (e) => {
    if (e.type === "error") failed = e.error;
  }, s.skill).catch((e) => {
    failed = e instanceof Error ? e.message : String(e);
  });
  if (failed) {
    console.error("Automation Ask Zippie step failed:", run.id, failed);
    await took.giveBack(); // the same as a chat that fails
  }
  return failed ? { ok: false, note: stepLine(s), fatal: "Zippie couldn't finish this step. The chat shows how far it got." } : { ok: true, note: stepLine(s) };
}

/** Zippie's last words in the run's chat, for the email and team chat steps. */
async function lastAnswer(db: SupabaseClient, threadId: string | null) {
  if (!threadId) return "";
  const { data } = await db.from("ask_messages").select("text").eq("thread_id", threadId).eq("role", "assistant").neq("text", "").order("id", { ascending: false }).limit(1).maybeSingle();
  return ((data as { text?: string } | null)?.text ?? "").trim();
}
const chatUrl = (threadId: string | null) => (threadId ? `${appUrl()}/home?chat=${threadId}` : `${appUrl()}/automations`);

async function email(db: SupabaseClient, run: Run, task: Task, s: Extract<Step, { type: "email" }>, by: string) {
  const text = await lastAnswer(db, run.thread_id);
  if (!text) return { ok: false, note: `${stepLine(s)}: nothing to send yet, so it was skipped` };
  let q = db.from("workspace_members").select("user_id, email, role").eq("workspace_id", run.workspace_id);
  if (s.to === "me") q = q.eq("user_id", by);
  if (s.to === "admins") q = q.in("role", ["owner", "admin"]);
  const { data } = await q;
  const people = ((data ?? []) as { user_id: string; email: string | null }[]).filter((p): p is { user_id: string; email: string } => Boolean(p.email));
  const names = await namesOf(db, people.map((p) => p.user_id)).catch(() => new Map<string, string>());
  let sent = 0;
  for (const p of people) {
    const footer = { name: names.get(p.user_id) ?? null, text: `You get this because the automation "${task.name}" sends it.`, links: [{ label: "Change this automation", url: `${appUrl()}/automations?automation=${task.id}` }] };
    if (await sendBuilt([p.email], automationEmail({ name: task.name, answer: text, subject: s.subject, url: chatUrl(run.thread_id) }, footer)).catch(() => false)) sent++;
  }
  return sent ? { ok: true, note: `${stepLine(s)}: sent to ${sent === 1 ? "1 person" : `${sent} people`}` } : { ok: false, note: `${stepLine(s)}: no email went out` };
}

async function chat(db: SupabaseClient, run: Run, task: Task) {
  const text = await lastAnswer(db, run.thread_id);
  if (!text) return { ok: false, note: "Post to team chat: nothing to send yet, so it was skipped" };
  const { alertTargetFor, teamChatSend } = await import("./integrations");
  const to = await alertTargetFor(db, run.workspace_id, (await runBrand(db, run, task))?.id ?? null);
  if (!to.slack && !to.teams && !to.discord) return { ok: false, note: "Post to team chat: no team chat is connected. Connect Slack, Teams or Discord in Settings, then Integrations" };
  const body = text.length > 2800 ? `${text.slice(0, 2800)}…\n\nThe rest is in the chat: ${chatUrl(run.thread_id)}` : text;
  await teamChatSend(to, task.name, [body]);
  return { ok: true, note: "Posted to team chat" };
}
