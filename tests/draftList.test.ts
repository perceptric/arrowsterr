import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import type { PlanPiece } from "../src/lib/planView.ts";

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { amountWritten, draftGroups } = await import("../src/lib/draftList.ts");

const piece = (id: string, p: Partial<PlanPiece>) => ({ id, needs: null, shown: "writing", due_date: null, assignee_id: null, write: { kind: "draft" }, ...p }) as PlanPiece;

test("drafts are grouped by what they need, the stuck ones first", () => {
  const groups = draftGroups([
    piece("busy", { write: { kind: "busy", label: "Writing" } as PlanPiece["write"] }),
    piece("ready", { shown: "ready" }),
    piece("outline", { write: { kind: "review" } as PlanPiece["write"] }),
    piece("stuck", { needs: "Google didn't answer.", shown: "ready" }),
    piece("dana", { assignee_id: "u1" }),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.id, g.pieces.map((p) => p.id)]),
    [["attention", ["stuck"]], ["outline", ["outline"]], ["ready", ["ready"]], ["writing", ["busy", "dana"]]],
  );
});

test("the soonest due comes first, and no date comes last", () => {
  const [g] = draftGroups([piece("none", { shown: "ready" }), piece("late", { shown: "ready", due_date: "2027-02-01" }), piece("soon", { shown: "ready", due_date: "2027-01-01" })]);
  assert.deepEqual(g!.pieces.map((p) => p.id), ["soon", "late", "none"]);
});

test("a published piece and an untouched idea aren't drafts", () => {
  assert.deepEqual(draftGroups([piece("live", { shown: "published" }), piece("idea", { shown: "planned", write: { kind: "outline" } as PlanPiece["write"] })]), []);
});

test("how much is written reads in plain words", () => {
  const p = { title: null, headings: [], words: 0, written: null, at: null };
  assert.equal(amountWritten(undefined), "");
  assert.equal(amountWritten({ ...p, words: 2140 }), "2,140 words");
  assert.equal(amountWritten({ ...p, written: 1 }), "1 part written");
  assert.equal(amountWritten({ ...p, written: 0 }), "");
});
