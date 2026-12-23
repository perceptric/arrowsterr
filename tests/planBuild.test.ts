import assert from "node:assert/strict";
import { test } from "node:test";
import { buildOffer, failedRun, planRows, runAhead, stepIndex, STEPS, toItem } from "../src/lib/planBuild.ts";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const DAY = 864e5;
const run = (id: string, status: "running" | "done" | "failed", ago: number, error: string | null = null) => ({ id, status, error, created_at: new Date(NOW - ago).toISOString() });

test("the first plan can be built on any plan, and nothing is offered before the runs are read", () => {
  assert.equal(buildOffer(null, true, NOW).kind, "unknown");
  assert.equal(buildOffer([], false, NOW).kind, "build");
  assert.equal(buildOffer([run("a", "failed", DAY)], true, NOW).kind, "build");
});

test("a plan being built is never offered again, until it's 20 minutes old", () => {
  assert.equal(buildOffer([run("a", "running", 60_000)], true, NOW).kind, "running");
  assert.equal(buildOffer([run("b", "failed", 1000), run("a", "running", 60_000)], true, NOW).kind, "running");
  assert.equal(buildOffer([run("a", "running", 21 * 60_000)], true, NOW).kind, "build");
});

test("paid plans refresh 30 days after the last plan, and others upgrade first", () => {
  assert.deepEqual(buildOffer([run("a", "done", 10 * DAY)], true, NOW), { kind: "wait", until: new Date(NOW + 20 * DAY) });
  assert.equal(buildOffer([run("a", "done", 30 * DAY)], true, NOW).kind, "refresh");
  assert.equal(buildOffer([run("b", "failed", DAY), run("a", "done", 31 * DAY)], true, NOW).kind, "refresh");
  assert.equal(buildOffer([run("a", "done", 40 * DAY)], false, NOW).kind, "upgrade");
});

test("a failed plan is shown until a newer one, and a stopped one never is", () => {
  assert.equal(failedRun([run("b", "failed", 1000, "timeout"), run("a", "done", DAY)], NOW)?.id, "b");
  assert.equal(failedRun([run("a", "running", 21 * 60_000)], NOW)?.id, "a");
  assert.equal(failedRun([run("a", "running", 1000)], NOW), null);
  assert.equal(failedRun([run("a", "failed", 1000, "Stopped.")], NOW), null);
  assert.equal(failedRun([run("b", "done", 1000), run("a", "failed", DAY, "timeout")], NOW), null);
});

test("of two runs started at once, exactly one goes on", () => {
  const a = run("a", "running", 20);
  const b = run("b", "running", 10);
  const twin = { ...b, id: "c" };
  assert.equal(runAhead(a, [b, a]), null);
  assert.equal(runAhead(b, [b, a])?.id, "a");
  assert.equal(runAhead(b, [twin, b]), null);
  assert.equal(runAhead(twin, [twin, b])?.id, "b");
  assert.equal(runAhead(a, []), null);
});

test("a run's words lead to its step", () => {
  assert.equal(STEPS[stepIndex("Reading the sitemap")], "Sitemap");
  assert.equal(STEPS[stepIndex("Finding clusters")], "Clusters");
  assert.equal(stepIndex("Starting"), 0);
});

test("a finished plan becomes pieces: new pages and pages to update", () => {
  const rows = planRows({
    keywords: [
      { keyword: "crm", group: "g", kd: 10, intent: "buy", cpc: 2 },
      { keyword: "best crm", group: "g", kd: 20, competitor: "rival.com" },
    ],
    groups: [{ id: "g", primary: "crm", stage: "bofu", volume: 100, theme: "CRM" }],
    updates: [{ keyword: "sales tips", page: "https://x.com/tips", stage: "tofu", volume: 5, kd: 1, intent: null, theme: "Sales", cpc: null, rank: 12 }],
  } as never);
  assert.deepEqual(rows.map((r) => [r.keyword, r.action, r.others, r.source]), [
    ["crm", "new", ["best crm"], "content plan: rival.com"],
    ["sales tips", "update", [], "content plan: your sitemap"],
  ]);
  const item = toItem("s", rows[1]);
  assert.equal(item.site_id, "s");
  assert.equal(item.current_url, "https://x.com/tips");
  assert.equal(item.current_rank, 12);
  assert.equal(item.due_date, null);
});
