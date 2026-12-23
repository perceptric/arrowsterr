import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanAutomation, dueTasks, listening, nextTaskRun, runProblem, runTitle, stepLine, stepsOf, taskWhenLine, triggerLine, waitUntil, type Step, type TaskWhen } from "../src/lib/zippieTasks.ts";

const at = (repeat: TaskWhen["repeat"], more: Partial<TaskWhen> = {}): TaskWhen => ({ repeat, weekday: null, monthday: null, hour: 9, timezone: "UTC", ...more });
// Sunday, Dec 20 2026, 10:00 UTC.
const sunday = Date.parse("2026-12-20T10:00:00Z");

test("next run for each repeat, in the task's own time zone", () => {
  assert.equal(nextTaskRun(at("manual"), sunday), null);
  assert.equal(nextTaskRun({ ...at("daily"), trigger: "event" }, sunday), null, "only a schedule has a next time");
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
  assert.equal(taskWhenLine(at("manual")), "Runs when you press Run");
});

test("an automation is cleaned before it's saved, and a half-built one saves as a draft", () => {
  const empty = cleanAutomation({});
  assert.ok("value" in empty);
  assert.equal(empty.value.name, "Untitled automation");
  assert.equal(empty.value.trigger, "manual");
  assert.equal(empty.value.repeat, "manual", "only a schedule keeps a repeat");
  const sched = cleanAutomation({ trigger: "schedule", repeat: "monthly", monthday: 31, weekday: 3, hour: 30, timezone: "Nowhere/Land" });
  assert.ok("value" in sched);
  assert.equal(sched.value.monthday, 1, "a day past 28 falls back to the 1st");
  assert.equal(sched.value.weekday, null, "only the day the repeat uses is kept");
  assert.equal(sched.value.hour, 9);
  assert.equal(sched.value.timezone, "UTC");
  const ev = cleanAutomation({ trigger: "event", event: "nope", brand_id: "x" });
  assert.ok("value" in ev && ev.value.event === null && ev.value.brand_id === null, "unknown events and odd brand ids are dropped");
  const steps = cleanAutomation({ steps: [{ type: "wait", amount: 99, unit: "days" }, { type: "email", to: "boss" }, { type: "rocket" }, { type: "ask", prompt: "Hi", skill: " " }] });
  assert.ok("value" in steps);
  assert.deepEqual(
    steps.value.steps.map((s) => ({ ...s, id: undefined })),
    [
      { type: "wait", unit: "days", amount: 30, id: undefined },
      { type: "email", to: "me", subject: "", id: undefined },
      { type: "ask", prompt: "Hi", skill: null, id: undefined },
    ],
  );
  assert.ok("error" in cleanAutomation({ steps: Array.from({ length: 13 }, () => ({ type: "chat" })) }));
});

test("an automation says what it still needs before it can run", () => {
  const ask = (prompt: string): Step => ({ id: "a", type: "ask", prompt, skill: null });
  assert.match(runProblem({ trigger: "event", event: null, steps: [ask("x")] }) ?? "", /Pick what starts/);
  assert.match(runProblem({ trigger: "manual", event: null, steps: [] }) ?? "", /Add a step/);
  assert.equal(runProblem({ trigger: "manual", event: null, steps: [{ id: "w", type: "wait", amount: 1, unit: "days" }, ask(" ")] }), "Step 2 needs words: tell Zippie what to do.");
  assert.match(runProblem({ trigger: "manual", event: null, steps: [{ id: "c", type: "chat" }] }) ?? "", /Ask Zippie step/);
  assert.equal(runProblem({ trigger: "schedule", event: null, steps: [ask("Check"), { id: "c", type: "chat" }] }), null);
});

test("old one-instruction tasks become an Ask Zippie step", () => {
  assert.deepEqual(stepsOf({ steps: [], prompt: "Check it", skill: "audit" }), [{ id: "s1", type: "ask", prompt: "Check it", skill: "audit" }]);
  assert.deepEqual(stepsOf({ steps: [], prompt: "" }), []);
});

test("steps and triggers read like a person wrote them", () => {
  assert.equal(stepLine({ id: "w", type: "wait", amount: 1, unit: "days" }), "Wait 1 day");
  assert.equal(stepLine({ id: "w", type: "wait", amount: 4, unit: "hours" }), "Wait 4 hours");
  assert.equal(stepLine({ id: "e", type: "email", to: "admins", subject: "" }), "Email the admins");
  assert.equal(stepLine({ id: "c", type: "chat" }), "Post to team chat");
  assert.equal(triggerLine({ trigger: "manual", event: null, ...at("manual") }), "When you press Run");
  assert.equal(triggerLine({ trigger: "schedule", event: null, ...at("weekly", { weekday: 1 }) }), "Every Monday at 09:00");
  assert.equal(triggerLine({ trigger: "event", event: null, ...at("manual") }), "Pick what starts it");
  assert.equal(waitUntil({ id: "w", type: "wait", amount: 2, unit: "days" }, sunday).toISOString(), "2026-12-22T10:00:00.000Z");
});

test("an event starts the automations that listen for it, for its brand", () => {
  const a = (id: string, more: object) => ({ id, active: true, trigger: "event" as const, event: "post.published" as const, brand_id: null, ...more });
  const tasks = [a("any", {}), a("mine", { brand_id: "b1" }), a("other", { brand_id: "b2" }), a("off", { active: false }), a("alert", { event: "visibility.alert" }), a("sched", { trigger: "schedule" })];
  assert.deepEqual(listening(tasks, "post.published", { brand: { id: "b1" } }).map((t) => t.id), ["any", "mine"]);
  assert.deepEqual(listening(tasks, "post.published", { draft: { brand_id: "b2" } }).map((t) => t.id), ["any", "other"]);
});

test("due tasks run once for their due time, then move on", () => {
  const tasks = [
    { id: "a", active: true, next_run_at: "2026-12-20T09:00:00Z", ...at("daily") },
    { id: "b", active: false, next_run_at: "2026-12-20T09:00:00Z", ...at("daily") },
    { id: "c", active: true, next_run_at: "2026-12-20T11:00:00Z", ...at("daily", { hour: 11 }) },
    { id: "d", active: true, next_run_at: null, ...at("manual") },
    { id: "f", active: true, next_run_at: "2026-12-20T09:00:00Z", trigger: "event" as const, ...at("daily") },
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
