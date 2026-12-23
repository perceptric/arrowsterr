import { test } from "node:test";
import assert from "node:assert/strict";
import { asPlanItem, type PlanItem } from "../src/lib/contentPlan.ts";
import type { CalendarItem } from "../src/lib/db.ts";
import { rankBetween, ranksBefore } from "../src/lib/rank.ts";
import { dayLabel, keywordLines, mergePoll, OUTLINE_PARTS } from "../src/lib/planView.ts";
import { MAX_H2S } from "../src/lib/writerBrief.ts";

const piece = (id: string, extra: Partial<PlanItem> = {}): PlanItem => asPlanItem({ id, keyword: id, status: "planned", due_date: null, ...extra } as CalendarItem & Partial<PlanItem>);

test("a poll never puts back the value a person is changing", () => {
  const mine = [piece("a", { rev: 4, due_date: "2027-01-08" }), piece("b", { rev: 2 })];
  const fresh = [piece("a", { rev: 4, due_date: null }), piece("b", { rev: 3, due_date: "2027-01-09" }), piece("c")];
  const out = mergePoll(fresh, mine, new Set(["a"]));
  assert.deepEqual(out.map((x) => x.due_date), ["2027-01-08", "2027-01-09", null]);
});

test("a slow poll never brings back an older copy", () => {
  assert.equal(mergePoll([piece("a", { rev: 3 })], [piece("a", { rev: 5 })], new Set())[0].rev, 5);
});

test("a piece someone else deleted leaves the plan", () => {
  assert.deepEqual(mergePoll([piece("a")], [piece("a"), piece("b")], new Set()).map((x) => x.id), ["a"]);
});

test("pasted lines become keywords, once each", () => {
  assert.deepEqual(keywordLines(" crm tools \n\nCRM  Tools\nbest crm"), ["crm tools", "best crm"]);
  assert.deepEqual(keywordLines("one\r\ntwo\r\n"), ["one", "two"]);
  assert.deepEqual(keywordLines(" \n "), []);
});

test("a date names its year only when it's far from today", () => {
  assert.equal(dayLabel("2027-01-05", "2026-12-23"), "Jan 5");
  assert.equal(dayLabel("2026-11-24", "2026-12-23"), "Nov 24");
  assert.equal(dayLabel("2027-12-01", "2026-12-23"), "Dec 1, 2027");
  assert.equal(dayLabel("2025-03-02", "2026-12-23"), "Mar 2, 2025");
});

test("pieces added together go on top, in the order they were typed, with room between them", () => {
  for (const first of [null, "a0", "a00001", "01", "0i"]) {
    const ranks = ranksBefore(first, 12);
    assert.deepEqual([...ranks].sort(), ranks);
    assert.equal(new Set(ranks).size, 12);
    if (first) assert.ok(ranks.at(-1)! < first, `${ranks.at(-1)} before ${first}`);
    const between = rankBetween(ranks[3], ranks[4]);
    assert.ok(ranks[3] < between && between < ranks[4]);
  }
});

test("the database's own ranks leave room between any two of them", () => {
  // As supabase/118 makes them: the backfill numbers each site's pieces, and a new piece gets its time in microseconds.
  const key = (n: number) => `b${String(n).padStart(16, "0")}1`;
  const keys = [key(1), key(2), key(9), key(10), key(1_798_000_000_000_000), key(1_798_000_000_000_001)];
  assert.deepEqual([...keys].sort(), keys);
  for (const [i, k] of keys.entries()) {
    const next = keys[i + 1] ?? null;
    const between = rankBetween(k, next);
    assert.ok(k < between && (next === null || between < next), `${k} < ${between} < ${next}`);
    assert.notEqual(between.at(-1), "0");
    assert.ok(rankBetween(null, k) < k);
  }
});

test("a draft's progress counts every heading an outline can hold", () => {
  assert.equal(OUTLINE_PARTS, MAX_H2S);
});
