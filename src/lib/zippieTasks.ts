// Zippie's automations (stored as zippie_tasks): a saved job Zippie runs whenever you press Run, or on a schedule.
// Each run is a new chat, marked with the task (ask_threads.task_id), so the answer waits in Zippie Chats.
// Pure, shared by the server, the browser and tests. zippieTasksServer.ts does the reading, writing and running.
import { nextAt, validZone, WEEKDAYS, MAX_MONTHDAY } from "./schedules.ts";

export type Repeat = "manual" | "daily" | "weekdays" | "weekly" | "monthly";
export type TaskWhen = { repeat: Repeat; weekday: number | null; monthday: number | null; hour: number; timezone: string };
export type TaskInput = TaskWhen & { name: string; prompt: string; skill: string | null };
export type ZippieTask = TaskInput & {
  id: string;
  created_by: string | null;
  active: boolean;
  next_run_at: string | null;
  last_run_at: string | null;
  last_status: "done" | "failed" | null;
  last_error: string | null;
  last_thread_id: string | null;
  created_at: string;
};

export const REPEATS: { id: Repeat; label: string }[] = [
  { id: "manual", label: "Only when I run it" },
  { id: "daily", label: "Every day" },
  { id: "weekdays", label: "Weekdays" },
  { id: "weekly", label: "Every week" },
  { id: "monthly", label: "Every month" },
];
/** How many automations one workspace may keep. Each run uses tasks like any message to Zippie. */
export const MAX_TASKS = 25;
export const MAX_PROMPT = 4000;
export const MAX_NAME = 80;

/** The next time a task is due, strictly after `after`. Null for a task that only runs when someone presses Run now. */
export function nextTaskRun(w: TaskWhen, after: Date | number): Date | null {
  if (w.repeat === "manual") return null;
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

/** A run's chat name: the task's name and the day it ran, like "Weekly AI check · Dec 21". */
export function runTitle(name: string, at: Date | number, timezone: string) {
  const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: validZone(timezone) ? timezone : "UTC" }).format(at);
  return `${name.slice(0, MAX_NAME - 10)} · ${day}`;
}

/** A task from the browser, checked. A name is made from the instruction when it's left blank. */
export function cleanTask(x: unknown): { value: TaskInput } | { error: string } {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const prompt = String(o.prompt ?? "").trim().slice(0, MAX_PROMPT);
  if (!prompt) return { error: "Tell Zippie what to do." };
  const repeat = (REPEATS.find((r) => r.id === o.repeat)?.id ?? "manual") as Repeat;
  const hour = Math.floor(Number(o.hour));
  if (repeat !== "manual" && !(hour >= 0 && hour <= 23)) return { error: "Pick a time." };
  const weekday = Math.floor(Number(o.weekday));
  const monthday = Math.floor(Number(o.monthday));
  if (repeat === "weekly" && !(weekday >= 0 && weekday <= 6)) return { error: "Pick a day of the week." };
  if (repeat === "monthly" && !(monthday >= 1 && monthday <= MAX_MONTHDAY)) return { error: `Pick a day from 1 to ${MAX_MONTHDAY}.` };
  const timezone = String(o.timezone ?? "");
  const firstLine = prompt.split("\n")[0]!.trim();
  const name = String(o.name ?? "").trim().slice(0, MAX_NAME) || (firstLine.length > 48 ? `${firstLine.slice(0, 47).trimEnd()}…` : firstLine);
  const skill = String(o.skill ?? "").trim().slice(0, 200) || null;
  return {
    value: {
      name,
      prompt,
      skill,
      repeat,
      weekday: repeat === "weekly" ? weekday : null,
      monthday: repeat === "monthly" ? monthday : null,
      hour: repeat === "manual" ? 9 : hour,
      timezone: validZone(timezone) ? timezone : "UTC",
    },
  };
}

/**
 * The scheduler's work for one tick: every task that's on and due by now runs once for its due time, then moves to
 * its next time after now. Times missed while the worker was down run once, never caught up one by one.
 */
export function dueTasks<T extends TaskWhen & { id: string; active: boolean; next_run_at: string | null }>(tasks: T[], now: number) {
  return tasks
    .filter((t) => t.active && t.repeat !== "manual" && t.next_run_at && Date.parse(t.next_run_at) <= now)
    .map((t) => ({ task: t, dueAt: t.next_run_at!, next: nextTaskRun(t, now)?.toISOString() ?? null }));
}
