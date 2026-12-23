// Automations (stored as zippie_tasks): a trigger, then steps Zippie works through in order, like a workflow builder.
//   Trigger: when you press Run, on a schedule, or when something happens in Arrowsterr (the webhook events).
//   Steps:   Ask Zippie, Wait, Send an email, Post to your team chat.
// Each run is a row in automation_runs and, once Zippie is asked something, a chat marked with the automation
// (ask_threads.task_id), so the answer waits in Zippie Chats. Pure, shared by the server, the browser and tests.
// zippieTasksServer.ts does the reading, writing and running.
import { EVENTS, type EventName } from "./integrationTypes.ts";
import { nextAt, validZone, WEEKDAYS, MAX_MONTHDAY } from "./schedules.ts";

export type Repeat = "manual" | "daily" | "weekdays" | "weekly" | "monthly";
export type TriggerKind = "manual" | "schedule" | "event";
export type TaskWhen = { repeat: Repeat; weekday: number | null; monthday: number | null; hour: number; timezone: string };
export type Step =
  | { id: string; type: "ask"; prompt: string; skill: string | null }
  | { id: string; type: "wait"; amount: number; unit: "hours" | "days" }
  | { id: string; type: "email"; to: "me" | "admins" | "everyone"; subject: string }
  | { id: string; type: "chat" };
export type StepType = Step["type"];
export type Automation = TaskWhen & { name: string; trigger: TriggerKind; event: EventName | null; brand_id: string | null; steps: Step[] };
export type ZippieTask = Automation & {
  id: string;
  created_by: string | null;
  active: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  last_status: "done" | "failed" | null;
  last_error: string | null;
  last_thread_id: string | null;
  created_at: string;
  /** Before supabase/114_automations.sql: the one instruction an automation had. Read into steps by stepsOf. */
  prompt?: string;
  skill?: string | null;
};
export type RunStatus = "queued" | "running" | "waiting" | "done" | "failed";
export type RunLog = { step: number; ok: boolean; note: string; at: string };
export type AutomationRun = {
  id: string;
  task_id: string;
  thread_id: string | null;
  status: RunStatus;
  step: number;
  started_by: "manual" | "schedule" | "event";
  event: string | null;
  resume_at: string | null;
  error: string | null;
  log: RunLog[];
  created_at: string;
  updated_at: string;
};

export const REPEATS: { id: Exclude<Repeat, "manual">; label: string }[] = [
  { id: "daily", label: "Every day" },
  { id: "weekdays", label: "Weekdays" },
  { id: "weekly", label: "Every week" },
  { id: "monthly", label: "Every month" },
];
export const TRIGGERS: { id: TriggerKind; label: string; hint: string }[] = [
  { id: "manual", label: "When I press Run", hint: "Run it yourself, whenever you need it." },
  { id: "schedule", label: "On a schedule", hint: "Every day, weekday, week or month, at a time you pick." },
  { id: "event", label: "When something happens", hint: "Like a visibility drop or a page going live." },
];
/** The app's events, in words people use. The same events go to webhooks (integrationTypes.ts). */
export const EVENT_LABELS: Record<EventName, string> = {
  "daily.result": "After the daily AI check",
  "visibility.alert": "When AI visibility moves or a competitor passes you",
  "brief.ready": "When a content brief is ready",
  "post.published": "When a page goes live on your site",
  "draft.created": "When a draft comes in from outside",
  "draft.updated": "When an outside draft changes",
  "shopping.alert": "When AI Shopping spots a problem",
};
export const STEP_TYPES: { id: StepType; label: string; hint: string }[] = [
  { id: "ask", label: "Ask Zippie", hint: "Zippie does the work, with any skill" },
  { id: "wait", label: "Wait", hint: "Pause for hours or days" },
  { id: "email", label: "Send email", hint: "Zippie's last answer, to you or the team" },
  { id: "chat", label: "Post to team chat", hint: "Slack, Teams or Discord, from Settings" },
];
export const EMAIL_TO: { id: "me" | "admins" | "everyone"; label: string }[] = [
  { id: "me", label: "Me" },
  { id: "admins", label: "Workspace admins" },
  { id: "everyone", label: "Everyone in the workspace" },
];

/** How many automations one workspace may keep. Each Ask Zippie step uses tasks like any message to Zippie. */
export const MAX_TASKS = 25;
export const MAX_STEPS = 12;
export const MAX_PROMPT = 4000;
export const MAX_NAME = 80;
export const MAX_WAIT_DAYS = 30;

const isEvent = (x: unknown): x is EventName => typeof x === "string" && x in EVENTS;
const stepId = () => `s${Math.random().toString(36).slice(2, 9)}`;

/** A new step of a type, with sensible defaults. */
export function newStep(type: StepType): Step {
  const id = stepId();
  if (type === "wait") return { id, type, amount: 1, unit: "days" };
  if (type === "email") return { id, type, to: "me", subject: "" };
  if (type === "chat") return { id, type };
  return { id, type: "ask", prompt: "", skill: null };
}

/** An automation's steps. Rows from before 114_automations.sql keep their one instruction as an Ask Zippie step. */
export function stepsOf(t: { steps?: unknown; prompt?: string | null; skill?: string | null }): Step[] {
  if (Array.isArray(t.steps) && t.steps.length) return t.steps as Step[];
  return t.prompt?.trim() ? [{ id: "s1", type: "ask", prompt: t.prompt, skill: t.skill ?? null }] : [];
}

/** The next time a scheduled automation is due, strictly after `after`. Null for anything that isn't on a schedule. */
export function nextTaskRun(w: TaskWhen & { trigger?: TriggerKind }, after: Date | number): Date | null {
  if (w.repeat === "manual" || (w.trigger && w.trigger !== "schedule")) return null;
  return nextAt(after, w.hour, w.timezone, (_y, _m, d, wd) => {
    if (w.repeat === "weekdays") return wd >= 1 && wd <= 5;
    if (w.repeat === "weekly") return wd === (w.weekday ?? 1);
    if (w.repeat === "monthly") return d === (w.monthday ?? 1);
    return true;
  });
}

const th = (n: number) => (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");

/** "Every day at 09:00", "Weekdays at 08:00", "Every Monday at 09:00", "Monthly on the 1st at 14:00", "Runs when you press Run". */
export function taskWhenLine(w: TaskWhen) {
  const hour = `${String(w.hour).padStart(2, "0")}:00`;
  if (w.repeat === "manual") return "Runs when you press Run";
  if (w.repeat === "daily") return `Every day at ${hour}`;
  if (w.repeat === "weekdays") return `Weekdays at ${hour}`;
  if (w.repeat === "weekly") return `Every ${WEEKDAYS[w.weekday ?? 1]} at ${hour}`;
  const n = w.monthday ?? 1;
  return `Monthly on the ${n}${th(n)} at ${hour}`;
}

/** What starts an automation, in one line. */
export function triggerLine(a: Pick<Automation, "trigger" | "event"> & TaskWhen) {
  if (a.trigger === "schedule") return taskWhenLine(a);
  if (a.trigger === "event") return a.event ? EVENT_LABELS[a.event] : "Pick what starts it";
  return "When you press Run";
}

const quote = (s: string, n = 60) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1).trimEnd()}…` : one;
};

/** One step in a few words, for cards and the run log. */
export function stepLine(s: Step) {
  if (s.type === "ask") return s.prompt.trim() ? `Ask Zippie: “${quote(s.prompt)}”` : "Ask Zippie";
  if (s.type === "wait") return `Wait ${s.amount} ${s.unit === "hours" ? (s.amount === 1 ? "hour" : "hours") : s.amount === 1 ? "day" : "days"}`;
  if (s.type === "email") return s.to === "me" ? "Email you" : s.to === "admins" ? "Email the admins" : "Email everyone";
  return "Post to team chat";
}

/** A run's chat name: the automation's name and the day it ran, like "Weekly AI check · Dec 21". */
export function runTitle(name: string, at: Date | number, timezone: string) {
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: validZone(timezone) ? timezone : "UTC" }).format(at);
  return `${name.slice(0, MAX_NAME - 10)} · ${day}`;
}

function cleanStep(x: unknown): Step | null {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const id = typeof o.id === "string" && /^[\w-]{1,24}$/.test(o.id) ? o.id : stepId();
  if (o.type === "ask") return { id, type: "ask", prompt: String(o.prompt ?? "").slice(0, MAX_PROMPT), skill: String(o.skill ?? "").trim().slice(0, 200) || null };
  if (o.type === "wait") {
    const unit = o.unit === "hours" ? "hours" : "days";
    const max = unit === "hours" ? MAX_WAIT_DAYS * 24 : MAX_WAIT_DAYS;
    return { id, type: "wait", unit, amount: Math.min(max, Math.max(1, Math.floor(Number(o.amount)) || 1)) };
  }
  if (o.type === "email") return { id, type: "email", to: EMAIL_TO.find((t) => t.id === o.to)?.id ?? "me", subject: String(o.subject ?? "").trim().slice(0, 150) };
  if (o.type === "chat") return { id, type: "chat" };
  return null;
}

/**
 * An automation from the browser, made safe to save. A half-built one saves fine as a draft: what it still needs
 * before it can run is `runProblem`'s job.
 */
export function cleanAutomation(x: unknown): { value: Automation } | { error: string } {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const name = String(o.name ?? "").trim().slice(0, MAX_NAME) || "Untitled automation";
  const trigger: TriggerKind = o.trigger === "schedule" || o.trigger === "event" ? o.trigger : "manual";
  const steps = (Array.isArray(o.steps) ? o.steps : []).map(cleanStep).filter((s): s is Step => Boolean(s));
  if (steps.length > MAX_STEPS) return { error: `An automation can have ${MAX_STEPS} steps.` };
  const repeat = trigger === "schedule" ? (REPEATS.find((r) => r.id === o.repeat)?.id ?? "weekly") : "manual";
  const hour = Math.floor(Number(o.hour));
  const weekday = Math.floor(Number(o.weekday));
  const monthday = Math.floor(Number(o.monthday));
  const timezone = String(o.timezone ?? "");
  const brand = typeof o.brand_id === "string" && /^[0-9a-f-]{36}$/i.test(o.brand_id) ? o.brand_id : null;
  return {
    value: {
      name,
      trigger,
      event: trigger === "event" && isEvent(o.event) ? o.event : null,
      brand_id: trigger === "event" ? brand : null,
      steps,
      repeat,
      weekday: repeat === "weekly" ? (weekday >= 0 && weekday <= 6 ? weekday : 1) : null,
      monthday: repeat === "monthly" ? (monthday >= 1 && monthday <= MAX_MONTHDAY ? monthday : 1) : null,
      hour: hour >= 0 && hour <= 23 ? hour : 9,
      timezone: validZone(timezone) ? timezone : "UTC",
    },
  };
}

/** Why an automation can't run or be turned on yet, in words for the person building it. Null when it's ready. */
export function runProblem(a: Pick<Automation, "trigger" | "event" | "steps">): string | null {
  if (a.trigger === "event" && !a.event) return "Pick what starts this automation.";
  if (!a.steps.length) return "Add a step, so the automation has something to do.";
  const i = a.steps.findIndex((s) => s.type === "ask" && !s.prompt.trim());
  if (i >= 0) return `Step ${i + 1} needs words: tell Zippie what to do.`;
  if (!a.steps.some((s) => s.type === "ask")) return "Add an Ask Zippie step, so there's something to send.";
  return null;
}

/** The brand an event is about, when it names one. */
export function eventBrand(payload: Record<string, unknown>): string | null {
  const b = payload.brand as { id?: unknown } | undefined;
  const d = payload.draft as { brand_id?: unknown } | undefined;
  return typeof b?.id === "string" ? b.id : typeof d?.brand_id === "string" ? d.brand_id : null;
}

/** The automations an event starts: turned on, listening for it, and for its brand when they picked one. */
export function listening<T extends Pick<Automation, "trigger" | "event" | "brand_id"> & { active: boolean }>(tasks: T[], event: EventName, payload: Record<string, unknown>) {
  const brand = eventBrand(payload);
  return tasks.filter((t) => t.active && t.trigger === "event" && t.event === event && (!t.brand_id || t.brand_id === brand));
}

/** What started a run, as a note Zippie reads with the first Ask Zippie step. */
export function eventNote(event: EventName, payload: Record<string, unknown>) {
  const details = JSON.stringify(payload);
  return `This automation started because of an event in Arrowsterr: ${EVENT_LABELS[event].replace(/^When /, "").replace(/^After /, "after ")}. Use these details in your answer:\n${details.length > 3000 ? `${details.slice(0, 3000)}…` : details}`;
}

/**
 * The scheduler's work for one tick: every scheduled automation that's on and due by now runs once for its due time,
 * then moves to its next time after now. Times missed while the worker was down run once, never caught up one by one.
 */
export function dueTasks<T extends TaskWhen & { id: string; active: boolean; next_run_at: string | null; trigger?: TriggerKind }>(tasks: T[], now: number) {
  return tasks
    .filter((t) => t.active && t.repeat !== "manual" && (t.trigger ?? "schedule") === "schedule" && t.next_run_at && Date.parse(t.next_run_at) <= now)
    .map((t) => ({ task: t, dueAt: t.next_run_at!, next: nextTaskRun(t, now)?.toISOString() ?? null }));
}

/** When a Wait step ends. */
export function waitUntil(s: Extract<Step, { type: "wait" }>, from: number) {
  return new Date(from + s.amount * (s.unit === "hours" ? 3600_000 : 86_400_000));
}
