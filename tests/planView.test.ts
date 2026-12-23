import { test } from "node:test";
import assert from "node:assert/strict";
import { asPlanItem, type PlanItem } from "../src/lib/contentPlan.ts";
import type { CalendarItem } from "../src/lib/db.ts";
import {
  asPiece,
  autoDates,
  boardColumns,
  bulkWrite,
  clusterShare,
  dayCells,
  difficultyWord,
  gridDays,
  leftToAdd,
  listGroups,
  matches,
  planCsv,
  shownDay,
  turnPage,
  volumeLevel,
  volumePeers,
  type PlanPiece,
} from "../src/lib/planView.ts";
import type { WriteState } from "../src/lib/writeFlow.ts";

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
  due_date: null,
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
const IDLE: WriteState = { kind: "outline" };
const piece = (keyword: string, extra: Partial<PlanItem> = {}, write: WriteState = IDLE): PlanPiece =>
  asPiece(asPlanItem({ ...base, id: keyword, keyword, ...extra } as CalendarItem & Partial<PlanItem>), write, null);
const words = (ps: PlanPiece[]) => ps.map((p) => p.keyword);

test("empty volume and dates sort last, and are never 0", () => {
  const ps = [piece("none", { volume: null }), piece("low", { volume: 0 }), piece("high", { volume: 900 })];
  assert.deepEqual(words(listGroups(ps, [], "volume")[0].pieces), ["high", "low", "none"]);
  assert.equal(volumeLevel(null), 0);
  assert.equal(volumeLevel(0), 1);
});

test("pieces with no cluster, or one that is archived, sit in No cluster at the end", () => {
  const ps = [piece("a"), piece("b", { cluster_id: "c1" }), piece("c", { cluster_id: "gone" })];
  assert.deepEqual(listGroups(ps, [{ id: "c1", name: "Reviews" }], "rank").map((g) => [g.name, g.pieces.length]), [["Reviews", 1], ["No cluster", 2]]);
});

test("clusters keep the order passed in, and empty ones are left out", () => {
  const clusters = [{ id: "z", name: "Zebra" }, { id: "e", name: "Empty" }, { id: "a", name: "Apple" }];
  const ps = [piece("one", { cluster_id: "a" }), piece("two", { cluster_id: "z" })];
  assert.deepEqual(listGroups(ps, clusters, "rank").map((g) => g.id), ["z", "a"]);
});

test("sorting by due puts the earliest first and no date last; rank follows the board", () => {
  const ps = [piece("none", { rank: "a1" }), piece("later", { due_date: "2027-02-01", rank: "a2" }), piece("soon", { due_date: "2027-01-01", rank: "a3" })];
  assert.deepEqual(words(listGroups(ps, [], "due")[0].pieces), ["soon", "later", "none"]);
  assert.deepEqual(words(listGroups(ps, [], "rank")[0].pieces), ["none", "later", "soon"]);
});

test("the board always has four columns in order", () => {
  assert.deepEqual(boardColumns([]).map((c) => c.status), ["planned", "writing", "ready", "published"]);
});

test("columns are in rank order, and Published is newest first with undated ones last", () => {
  const live = (keyword: string, published_at: string | null, rank: string) => piece(keyword, { status: "published", published_at, rank });
  const cols = boardColumns([
    piece("second", { rank: "a2" }),
    piece("first", { rank: "a1" }),
    live("undated-b", null, "a4"),
    live("old", "2026-11-01T10:00:00+00:00", "a0"),
    live("undated-a", null, "a3"),
    live("new", "2026-12-01T10:00:00.5+00:00", "a9"),
  ]);
  assert.deepEqual(words(cols[0].pieces), ["first", "second"]);
  assert.deepEqual(words(cols[3].pieces), ["new", "old", "undated-a", "undated-b"]);
});

test("a piece's shown status, attention and next step come from the piece rules", () => {
  const busy = piece("a", {}, { kind: "busy", label: "Writing" });
  assert.deepEqual([busy.shown, busy.needs, busy.next], ["writing", null, null]);
  const failed = piece("b", { status: "writing" }, { kind: "retry", target: "draft", error: "It stopped.", briefId: null });
  assert.deepEqual([failed.shown, failed.needs, failed.next?.id], ["writing", "It stopped.", "retry"]);
});

test("the stored action stays, and the next step is next", () => {
  const p = piece("refresh", { action: "update" });
  assert.deepEqual([p.action, p.next?.id], ["update", "write"]);
});

test("search looks at the keyword, the cluster name and the other keywords, without case", () => {
  const p = piece("CRM tools", { cluster_id: "c1", secondary: ["Sales Software"] });
  const name = (id: string | null) => (id === "c1" ? "Reviews" : "");
  const hit = (q: string, cluster = "") => matches(p, { q, cluster }, name);
  assert.deepEqual([hit(""), hit("  crm "), hit("REVIEW"), hit("sales soft"), hit("invoices")], [true, true, true, true, false]);
  assert.deepEqual([hit("crm", "c1"), hit("crm", "c2"), hit("", "c1")], [true, false, true]);
  assert.equal(matches(piece("x"), { q: "", cluster: "" }, name), true);
});

test("a cluster's share is its published pieces of all of them", () => {
  const ps = [piece("a", { cluster_id: "c1", status: "published" }), piece("b", { cluster_id: "c1" }), piece("c", { cluster_id: "c2", status: "published" })];
  assert.deepEqual(clusterShare(ps, "c1"), { live: 1, all: 2 });
  assert.deepEqual(clusterShare(ps, "none-here"), { live: 0, all: 0 });
});

test("a month is whole weeks from Monday", () => {
  const d = gridDays("2027-01-12", "month");
  assert.equal(d[0], "2026-12-28");
  assert.equal(d.at(-1), "2027-01-31");
  assert.deepEqual(gridDays("2026-12-23", "week"), ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27"]);
});

test("a month or week across a year end stays whole", () => {
  const d = gridDays("2026-12-31", "month");
  assert.deepEqual([d[0], d.at(-1), d.length], ["2026-11-30", "2027-01-03", 35]);
  assert.deepEqual(gridDays("2027-01-01", "week"), ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
});

test("a month that starts on a Monday has no days before it", () => {
  const d = gridDays("2027-02-20", "month");
  assert.deepEqual([d[0], d.at(-1), d.length], ["2027-02-01", "2027-02-28", 28]);
  assert.equal(new Set(gridDays("2027-03-15", "month")).size, 35);
});

test("days hold their pieces, and days outside the month are marked", () => {
  const cells = dayCells(gridDays("2027-01-12", "month"), [piece("a", { due_date: "2027-01-05" }), piece("b")], "2027-01-12", "2027-01-05");
  assert.equal(cells[0].out, true);
  const five = cells.find((c) => c.day === "2027-01-05")!;
  assert.deepEqual([five.today, five.pieces.length], [true, 1]);
  assert.equal(cells.reduce((n, c) => n + c.pieces.length, 0), 1);
});

test("a week has no days outside it, even across a year end", () => {
  const cells = dayCells(gridDays("2027-01-01", "week"), [], "2027-01-01", "2026-12-31");
  assert.deepEqual(cells.map((c) => c.out), Array(7).fill(false));
  assert.deepEqual(cells.filter((c) => c.today).map((c) => c.day), ["2026-12-31"]);
});

test("a day's pieces are in board order, and a published piece sits on its due date", () => {
  const live = { status: "published", published_at: "2027-01-09T10:00:00Z" } as const;
  const ps = [piece("second", { due_date: "2027-01-05", rank: "b" }), piece("first", { due_date: "2027-01-05", rank: "a", ...live }), piece("no date", live)];
  const cells = dayCells(gridDays("2027-01-12", "month"), ps, "2027-01-12", "2027-01-05");
  assert.deepEqual(cells.filter((c) => c.pieces.length).map((c) => [c.day, words(c.pieces)]), [["2027-01-05", ["first", "second"]]]);
});

test("a calendar turns by a month or a week, and lands on today when it's there", () => {
  assert.equal(turnPage("2026-12-31", "month", 1, "2026-06-01"), "2027-01-01");
  assert.equal(turnPage("2027-01-31", "month", 1, "2026-06-01"), "2027-02-01");
  assert.equal(turnPage("2027-01-31", "month", -1, "2026-12-23"), "2026-12-23");
  assert.equal(turnPage("2028-03-31", "month", -1, "2026-06-01"), "2028-02-01");
  assert.equal(turnPage("2026-12-31", "week", 1, "2026-06-01"), "2027-01-04");
  assert.equal(turnPage("2027-01-10", "week", -1, "2027-01-02"), "2027-01-02");
});

test("auto dates skip taken days and start with pages closest to a sale, then volume", () => {
  const ps = [piece("tofu", { stage: "tofu", volume: 900 }), piece("bofu", { stage: "bofu", volume: 10 }), piece("mofu", { stage: "mofu", volume: 50 })];
  const out = autoDates(ps, ["2027-01-04"], "2027-01-04", 2);
  assert.deepEqual(out.map((x) => x.id), ["bofu", "mofu", "tofu"]);
  assert.equal(out.some((x) => x.due_date === "2027-01-04"), false);
  assert.equal(new Set(out.map((x) => x.due_date)).size, 3);
});

test("auto dates put no stage last, higher volume first, no volume last, and keep ties in order", () => {
  const ps = [
    piece("other", { stage: "brand" as PlanItem["stage"], volume: 5000 }),
    piece("unknown", { stage: "tofu", volume: null }),
    piece("zero", { stage: "tofu", volume: 0 }),
    piece("tie-b", { stage: "tofu", volume: 20 }),
    piece("tie-a", { stage: "tofu", volume: 20 }),
    piece("unstaged", { volume: 6000 }),
  ];
  assert.deepEqual(autoDates(ps, [], "2027-01-04", 5).map((x) => x.id), ["tie-b", "tie-a", "zero", "unknown", "unstaged", "other"]);
});

test("auto dates start on the start day, and a day taken twice costs one slot", () => {
  const out = autoDates([piece("a"), piece("b")], ["2027-01-04", "2027-01-04", "2026-12-01"], "2027-01-04", 2);
  assert.deepEqual(out.map((x) => x.due_date), ["2027-01-06", "2027-01-11"]);
  assert.equal(autoDates([piece("a")], [], "2027-01-04", 2)[0].due_date, "2027-01-04");
});

test("auto dates give every piece a date, past what one run of slots holds", () => {
  const many = Array.from({ length: 1100 }, (_, i) => piece(`k${i}`));
  const dates = autoDates(many, ["2027-01-11"], "2027-01-04", 1).map((x) => x.due_date);
  assert.equal(dates.length, many.length);
  assert.equal(new Set(dates).size, many.length);
  assert.equal(dates.includes("2027-01-11"), false);
  assert.deepEqual([...dates].sort(), dates);
});

test("volume and difficulty change at their limits", () => {
  assert.deepEqual([99, 100, 399, 400, 899, 900].map(volumeLevel), [1, 2, 2, 3, 3, 4]);
  assert.deepEqual([29, 30, 49, 50, 69, 70].map(difficultyWord), ["Easy", "Medium", "Medium", "Hard", "Hard", "Very hard"]);
});

test("rows read without the new columns get safe values", () => {
  const p = piece("old");
  assert.deepEqual([p.cover, p.published_at, p.extra], [null, null, {}]);
});

test("a second sort turns volume and due around, and pieces without either stay last", () => {
  const ps = [piece("none", { rank: "a1" }), piece("low", { volume: 0, due_date: "2027-01-01", rank: "a2" }), piece("high", { volume: 900, due_date: "2027-02-01", rank: "a3" })];
  const order = (sort: "volume" | "due", desc: boolean) => words(listGroups(ps, [], sort, desc)[0].pieces);
  assert.deepEqual([order("volume", true), order("volume", false)], [["high", "low", "none"], ["low", "high", "none"]]);
  assert.deepEqual([order("due", false), order("due", true)], [["low", "high", "none"], ["high", "low", "none"]]);
});

test("pieces that sort the same stay in board order, both ways", () => {
  const ps = [piece("a", { volume: 10, rank: "a3" }), piece("b", { volume: 10, rank: "a1" }), piece("c", { volume: 10, rank: "a2" })];
  for (const desc of [true, false]) assert.deepEqual(words(listGroups(ps, [], "volume", desc)[0].pieces), ["b", "c", "a"]);
});

test("a published piece shows and sorts by the day it went out", () => {
  const live = piece("live", { status: "published", published_at: "2026-11-24T10:00:00+00:00", due_date: "2027-03-01" });
  assert.equal(shownDay(live), "2026-11-24");
  assert.equal(shownDay(piece("undated", { status: "published", due_date: "2026-10-01" })), "2026-10-01");
  assert.deepEqual(words(listGroups([piece("soon", { due_date: "2027-01-01" }), live], [], "due")[0].pieces), ["live", "soon"]);
});

test("a published piece shows the person's own day, whatever day it is in UTC", () => {
  const zone = process.env.TZ;
  const live = piece("live", { status: "published", published_at: "2027-01-02T02:00:00+00:00" });
  try {
    process.env.TZ = "America/Los_Angeles";
    assert.equal(shownDay(live), "2027-01-01");
    process.env.TZ = "Asia/Tokyo";
    assert.equal(shownDay(live), "2027-01-02");
    assert.equal(shownDay(piece("due", { due_date: "2027-01-05" })), "2027-01-05");
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
});

test("a box of keywords keeps only what was typed since they were sent", () => {
  assert.equal(leftToAdd("crm tools\nbest crm", "crm tools\nbest crm"), "");
  assert.equal(leftToAdd("CRM  tools\nbest crm\nnew one", "crm tools\nbest crm"), "new one");
  assert.equal(leftToAdd("crm tools for shops", "crm tools"), "crm tools for shops");
  assert.equal(leftToAdd("", "crm tools"), "");
  // The person may still be typing, so the rest stays as it was typed.
  assert.equal(leftToAdd("crm\nnew one\n", "crm"), "new one\n");
  assert.equal(leftToAdd("crm\nnew  one ", "crm"), "new  one ");
  assert.equal(leftToAdd("crm\n\nnew one\nnew one", "crm"), "\nnew one\nnew one");
  assert.equal(leftToAdd("first\ncrm\nlast", "crm\n"), "first\nlast");
  assert.equal(leftToAdd("crm\n\n", "crm"), "");
});

test("bulk Write starts only what the writer can start, and says why it leaves the rest", () => {
  const stopped: WriteState = { kind: "retry", target: "draft", error: "It stopped.", briefId: "b" };
  const ps = [
    piece("new"),
    piece("failed", { status: "writing" }, stopped),
    piece("theirs", { assignee_id: "u" }),
    piece("their stopped draft", { assignee_id: "u", status: "writing" }, stopped),
    piece("busy", {}, { kind: "busy", label: "Writing" }),
    piece("ready", { status: "review" }, { kind: "publish", docId: "d", draftId: null, briefId: null }),
    piece("live", { status: "published" }),
    piece("outline", {}, { kind: "review", briefId: "b" }),
    piece("blocked", { task_status: "blocked" }),
  ];
  const { start, left, why } = bulkWrite(ps);
  assert.deepEqual(words(start), ["new", "failed"]);
  assert.equal(left, 7);
  assert.equal(why, "2 already written, 1 being written, 2 with a teammate, 1 with an outline to review, 1 needing attention");
  assert.deepEqual(bulkWrite([ps[2], ps[3]]), { start: [], left: 2, why: "with a teammate" });
  assert.deepEqual(bulkWrite([]), { start: [], left: 0, why: "" });
});

test("the CSV keeps every column people export today", () => {
  const { head, rows } = planCsv([piece("crm", { volume: null, status: "review" })], { cluster: () => "Reviews", owner: () => "Zippie" });
  assert.deepEqual(head, ["keyword", "cluster", "job", "stage", "theme", "volume", "difficulty", "status", "due date", "owner", "page url", "now ranks", "also covers"]);
  assert.equal(rows[0][5], null);
  assert.equal(rows[0][7], "Ready");
});

test("each CSV cell sits under its heading, with the live page before the current one", () => {
  const full = piece("crm", { cluster_id: "c1", action: "update", stage: "bofu", theme: "Sales", volume: 90, difficulty: 12, due_date: "2027-01-02", current_url: "https://a.com/old", current_rank: 7, secondary: ["crm tools", "crm app"] });
  const name = { cluster: (id: string | null) => `cluster ${id}`, owner: () => "erin@example.com" };
  const cells = (p: PlanPiece) => planCsv([p], name).rows[0];
  assert.deepEqual(cells(full), ["crm", "cluster c1", "update", "bofu", "Sales", 90, 12, "Planned", "2027-01-02", "erin@example.com", "https://a.com/old", 7, "crm tools; crm app"]);
  assert.equal(cells({ ...full, url: "https://a.com/new" })[10], "https://a.com/new");
  assert.equal(cells(piece("stuck", { task_status: "blocked" }))[7], "Needs attention");
});

test("a piece's searches are drawn beside the most searched of its cluster, and always with its own", () => {
  const own = piece("own", { cluster_id: "c", volume: 10 });
  const mates = [90, 70, 50, 30, 20].map((volume) => piece(`v${volume}`, { cluster_id: "c", volume }));
  const all = [own, ...mates, piece("no volume", { cluster_id: "c" }), piece("elsewhere", { cluster_id: "d", volume: 999 })];
  assert.deepEqual(volumePeers(own, all).map((p) => p.keyword), ["v90", "v70", "v50", "v30", "own"]);
  assert.deepEqual(volumePeers(piece("x", { cluster_id: "c" }), all), []);
  const alone = piece("alone", { volume: 5 });
  assert.deepEqual(volumePeers(alone, [alone, piece("also alone", { volume: 9 })]), [alone]);
});
