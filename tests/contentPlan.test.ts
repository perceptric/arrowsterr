import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rankBetween } from "../src/lib/rank.ts";
import {
  activityText,
  addDays,
  asPlanItem,
  filterItems,
  groupItems,
  isLate,
  isoDay,
  localIsoDay,
  memberName,
  mentionsIn,
  NO_CLUSTER,
  NO_FILTER,
  rankAt,
  span,
  timelineRange,
  type PlanItem,
} from "../src/lib/contentPlan.ts";
import type { CalendarItem } from "../src/lib/db.ts";

const base = {
  site_id: "s",
  secondary: [],
  stage: null,
  theme: null,
  volume: null,
  difficulty: null,
  intent: null,
  cpc: null,
  status: "planned",
  owner: null,
  url: null,
  notes: null,
  source: null,
  created_at: "2026-12-01T00:00:00Z",
  action: "new",
  current_url: null,
  current_rank: null,
  brief_status: null,
  brief_error: null,
  brief_at: null,
} as const;
const SECOND = 2;
const MIDDLE = 1;
const WEEKS = 4;
const WEEK_DAYS = 7;
const MONDAY = 1;
const NEW_YEAR_GAP = 3;
const piece = (id: string, more: Partial<PlanItem> = {}): PlanItem => asPlanItem({ ...base, id, keyword: id, due_date: null, ...more } as CalendarItem & Partial<PlanItem>);

test("rank: a key between two keys sorts between them, and the ends stay open", () => {
  const mid = rankBetween("a0", "a2");
  assert.ok("a0" < mid && mid < "a2");
  assert.ok(rankBetween(null, "a0") < "a0");
  assert.ok(rankBetween("a00001", null) > "a00001");
  assert.throws(() => rankBetween("b", "a"));
});

test("rankAt: a dropped card lands between its neighbours, even when they share the default rank", () => {
  const col = [piece("x", { rank: "a00001" }), piece("y", { rank: "a00002" })];
  const r = rankAt(col, MIDDLE);
  assert.ok("a00001" < r && r < "a00002");
  assert.ok(rankAt(col, 0) < "a00001");
  assert.ok(rankAt(col, col.length) > "a00002");
  const same = [piece("p", { rank: "a0" }), piece("q", { rank: "a0" })];
  assert.ok(rankAt(same, MIDDLE) > "a0");
});

test("asPlanItem: rows read before 109 get the task defaults", () => {
  const p = piece("old", { status: "published" } as Partial<PlanItem>);
  assert.equal(p.task_status, "done");
  assert.deepEqual(p.labels, []);
  assert.equal(p.rev, 0);
  assert.equal(piece("new").task_status, "todo");
});

test("filterItems: search, cluster, assignee and status", () => {
  const items = [
    piece("seo tools", { cluster_id: "c1", assignee_id: "u1", task_status: "doing" }),
    piece("ai answers", { assigned_zippie: true, labels: ["launch"] }),
    piece("rank tracker", { cluster_id: "c1", task_status: "done" }),
  ];
  assert.deepEqual(filterItems(items, { ...NO_FILTER, q: "launch" }).map((i) => i.id), ["ai answers"]);
  assert.deepEqual(filterItems(items, { ...NO_FILTER, cluster: NO_CLUSTER }).map((i) => i.id), ["ai answers"]);
  assert.deepEqual(filterItems(items, { ...NO_FILTER, assignee: "zippie" }).map((i) => i.id), ["ai answers"]);
  assert.deepEqual(filterItems(items, { ...NO_FILTER, cluster: "c1", status: "done" }).map((i) => i.id), ["rank tracker"]);
});

test("groupItems: statuses in board order; named clusters first and No cluster last", () => {
  const items = [piece("a", { cluster_id: "c2" }), piece("b"), piece("c", { cluster_id: "c1", task_status: "review" })];
  const byStatus = groupItems(items, "status", { clusters: new Map(), people: new Map() });
  assert.deepEqual(byStatus.map((g) => g.id), ["todo", "doing", "review", "blocked", "done"]);
  assert.equal(byStatus[2]!.items[0]!.id, "c");
  const byCluster = groupItems(items, "cluster", { clusters: new Map([["c1", "Alpha"], ["c2", "Beta"]]), people: new Map() });
  assert.deepEqual(byCluster.map((g) => g.label), ["Alpha", "Beta", "No cluster"]);
});

test("dates: late pieces, timeline spans and the range start on a Monday", () => {
  assert.equal(isLate({ due_date: "2026-12-10", task_status: "doing" }, "2026-12-18"), true);
  assert.equal(isLate({ due_date: "2026-12-10", task_status: "done" }, "2026-12-18"), false);
  assert.deepEqual(span({ start_date: null, due_date: "2026-12-20" }), { from: "2026-12-13", to: "2026-12-20" });
  assert.deepEqual(span({ start_date: "2026-12-15", due_date: "2026-12-20" }), { from: "2026-12-15", to: "2026-12-20" });
  const r = timelineRange([{ start_date: null, due_date: "2026-12-24" }], "2026-12-18", WEEKS);
  assert.equal(new Date(`${r.from}T00:00:00Z`).getUTCDay(), MONDAY);
  assert.equal(r.days, WEEKS * WEEK_DAYS);
  assert.equal(addDays("2026-12-30", NEW_YEAR_GAP), "2027-01-02");
});

test("people: names from emails, @mentions and history lines", () => {
  assert.equal(memberName("dana.lee@x.com"), "Dana Lee");
  const people = [
    { id: "u1", name: "Dana Lee" },
    { id: "u2", name: "Sam Ortiz" },
  ];
  assert.deepEqual(mentionsIn("hi @dana and @zippie, mail sam@x.com", people), { ids: ["u1"], zippie: true });
  const who = (id: string | null) => (id === "u1" ? "Dana Lee" : "Zippie");
  assert.equal(activityText({ id: 1, item_id: "i", actor_id: "u1", kind: "status", detail: { to: "review" }, at: "" }, who), "Dana Lee moved it to Ready");
  assert.equal(activityText({ id: SECOND, item_id: "i", actor_id: null, kind: "assignee", detail: { zippie: true }, at: "" }, who), "Zippie assigned it to Zippie");
});

test("109 adds task fields, comments, history, views, alerts and the writer hand-off", () => {
  const sql = readFileSync("supabase/109_content_projects.sql", "utf8");
  const lines = sql.split("\n").map((l) => l.trim().toLowerCase());
  assert.ok(!lines.includes("begin;") && !lines.includes("commit;"), "no transaction of its own");
  assert.ok(!sql.toLowerCase().includes("concurrently"));
  ["task_status", "assignee_id", "assigned_zippie", "reviewer_id", "start_date", "priority", "labels", "waits_on", "rank", "blocked_note", "approved_at", "rev"].forEach((c) =>
    assert.ok(sql.includes(`alter table public.calendar_items add column if not exists ${c} `), c),
  );
  ["content_comments", "content_activity", "content_views", "content_alerts"].forEach((t) => {
    assert.ok(sql.includes(`create table if not exists public.${t} (`), t);
    assert.ok(sql.includes(`alter table public.${t} enable row level security`), t);
  });
  assert.ok(sql.includes("create or replace function public.writer_moves_item()"));
  assert.ok(sql.includes("create or replace function public.content_late_check() returns int"));
  assert.ok(sql.includes("revoke execute on function public.content_late_check() from public, anon, authenticated"));
});

test("today is the person's own day, whatever day it is in UTC", () => {
  const zone = process.env.TZ;
  try {
    process.env.TZ = "America/Los_Angeles";
    const evening = new Date("2027-01-01T02:00:00Z");
    assert.deepEqual([isoDay(evening), localIsoDay(evening)], ["2027-01-01", "2026-12-31"]);
    process.env.TZ = "Asia/Tokyo";
    const morning = new Date("2026-12-31T20:00:00Z");
    assert.deepEqual([isoDay(morning), localIsoDay(morning)], ["2026-12-31", "2027-01-01"]);
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});
