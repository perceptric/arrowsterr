import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanTask, dueTasks, nextTaskRun, runTitle, taskWhenLine, type TaskWhen } from "../src/lib/zippieTasks.ts";

const at = (repeat: TaskWhen["repeat"], more: Partial<TaskWhen> = {}): TaskWhen => ({ repeat, weekday: null, monthday: null, hour: 9, timezone: "UTC", ...more });
// Sunday, Dec 20 2026, 10:00 UTC.
const sunday = Date.parse("2026-12-20T10:00:00Z");

test("next run for each repeat, in the task's own time zone", () => {
  assert.equal(nextTaskRun(at("manual"), sunday), null);
  assert.equal(nextTaskRun(at("daily"), sunday)?.toISOString(), "2026-12-21T09:00:00.000Z", "9:00 already passed today");
  assert.equal(nextTaskRun(at("daily", { hour: 11 }), sunday)?.toISOString(), "2026-12-20T11:00:00.000Z");
  assert.equal(nextTaskRun(at("weekdays", { hour: 11 }), sunday)?.toISOString(), "2026-12-21T11:00:00.000Z", "skips Sunday");
  assert.equal(nextTaskRun(at("weekdays"), Date.parse("2026-12-25T10:00:00Z"))?.toISOString(), "2026-12-28T09:00:00.000Z", "Friday to Monday");
  assert.equal(nextTaskRun(at("weekly", { weekday: 3 }), sunday)?.toISOString(), "2026-12-23T09:00:00.000Z");
  assert.equal(nextTaskRun(at("monthly", { monthday: 1 }), sunday)?.toISOString(), "2027-01-01T09:00:00.000Z");
  assert.equal(nextTaskRun(at("daily", { timezone: "America/New_York" }), sunday)?.toISOString(), "2026-12-20T14:00:00.000Z", "9:00 in New York");
});

test("the when line reads like a person wrote it", () => {
  assert.equal(taskWhenLine(at("daily", { hour: 8 })), "Every day at 08:00");
  assert.equal(taskWhenLine(at("weekdays")), "Weekdays at 09:00");
  assert.equal(taskWhenLine(at("weekly", { weekday: 1 })), "Every Monday at 09:00");
  assert.equal(taskWhenLine(at("monthly", { monthday: 2, hour: 14 })), "Monthly on the 2nd at 14:00");
  assert.equal(taskWhenLine(at("manual")), "Runs when you press Run now");
});

test("a task is checked before it's saved", () => {
  assert.deepEqual(cleanTask({ prompt: "  " }), { error: "Tell Zippie what to do." });
  assert.deepEqual(cleanTask({ prompt: "x", repeat: "weekly", hour: 9, weekday: 9 }), { error: "Pick a day of the week." });
  assert.deepEqual(cleanTask({ prompt: "x", repeat: "monthly", hour: 9, monthday: 31 }), { error: "Pick a day from 1 to 28." });
  const ok = cleanTask({ prompt: "Check our AI visibility and tell me the one thing to fix first, in a few lines", repeat: "weekly", weekday: 1, hour: 9, monthday: 5, timezone: "Nowhere/Land", skill: "" });
  assert.ok("value" in ok);
  assert.equal(ok.value.name, "Check our AI visibility and tell me the one thi…", "a name from the instruction");
  assert.equal(ok.value.monthday, null, "only the day the repeat uses is kept");
  assert.equal(ok.value.timezone, "UTC");
  assert.equal(ok.value.skill, null);
  const odd = cleanTask({ prompt: "x", repeat: "hourly" });
  assert.ok("value" in odd && odd.value.repeat === "manual", "an unknown repeat runs only on demand");
});

test("due tasks run once for their due time, then move on", () => {
  const tasks = [
    { id: "a", active: true, next_run_at: "2026-12-20T09:00:00Z", ...at("daily") },
    { id: "b", active: false, next_run_at: "2026-12-20T09:00:00Z", ...at("daily") },
    { id: "c", active: true, next_run_at: "2026-12-20T11:00:00Z", ...at("daily", { hour: 11 }) },
    { id: "d", active: true, next_run_at: null, ...at("manual") },
    // The worker was down for days: one run, then the next time after now.
    { id: "e", active: true, next_run_at: "2026-12-14T09:00:00Z", ...at("weekly", { weekday: 1 }) },
  ];
  assert.deepEqual(dueTasks(tasks, sunday).map((w) => [w.task.id, w.dueAt, w.next]), [
    ["a", "2026-12-20T09:00:00Z", "2026-12-21T09:00:00.000Z"],
    ["e", "2026-12-14T09:00:00Z", "2026-12-21T09:00:00.000Z"],
  ]);
});

test("each run's chat is named for the task and the day", () => {
  assert.equal(runTitle("Weekly AI check", sunday, "UTC"), "Weekly AI check · Dec 20");
  assert.equal(runTitle("Weekly AI check", Date.parse("2026-12-20T23:30:00Z"), "Asia/Tokyo"), "Weekly AI check · Dec 21");
});
