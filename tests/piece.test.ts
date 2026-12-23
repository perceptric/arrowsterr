import assert from "node:assert/strict";
import { test } from "node:test";
import { attention, canMove, nextAction, PIECE_STATUSES, pieceStatus, readStatus, storedStatus, type PieceLike } from "../src/lib/piece.ts";
import type { WriteState } from "../src/lib/writeFlow.ts";

const p = (x: Partial<PieceLike> = {}): PieceLike => ({ status: "planned", url: null, task_status: "todo", assignee_id: null, assigned_zippie: false, blocked_note: null, ...x });
const none: WriteState = { kind: "outline" };
const doc: WriteState = { kind: "publish", docId: "d", draftId: null, briefId: null };
const busy: WriteState = { kind: "busy", label: "Writing" };
const failed: WriteState = { kind: "retry", target: "draft", error: "No pages", briefId: "b" };

test("each stored status shows as one of four", () => {
  assert.equal(pieceStatus(p({ status: "brief" }), none), "planned");
  assert.equal(pieceStatus(p({ status: "review" }), doc), "ready");
  assert.equal(pieceStatus(p({ status: "published" }), none), "published");
  assert.equal(pieceStatus(p(), busy), "writing");
});
test("a draft from an upload or your AI is Ready, and a teammate's own draft stays Writing", () => {
  assert.equal(pieceStatus(p({ status: "writing" }), doc), "ready");
  assert.equal(pieceStatus(p({ status: "planned" }), doc), "ready");
  assert.equal(pieceStatus(p({ status: "writing", assignee_id: "u" }), doc), "writing");
});
test("a stopped draft needs attention, with its reason", () => {
  assert.equal(attention(p(), failed), "No pages");
  assert.equal(attention(p({ task_status: "blocked", blocked_note: "Waiting on legal" }), none), "Waiting on legal");
  assert.equal(attention(p({ task_status: "blocked" }), none), "This piece is blocked.");
  assert.equal(attention(p({ status: "published", task_status: "done" }), failed), null);
});
test("one next action for each piece", () => {
  const label = (x: PieceLike, w: WriteState) => nextAction(x, w)?.label ?? null;
  assert.equal(label(p(), none), "Write");
  assert.equal(label(p(), { kind: "review", briefId: "b" }), "Review outline");
  assert.equal(label(p({ status: "writing" }), busy), null);
  assert.equal(label(p({ status: "writing", assignee_id: "u" }), doc), "Mark ready");
  assert.equal(label(p({ status: "review" }), doc), "Publish");
  assert.equal(label(p({ status: "review" }), none), "Add live link");
  assert.equal(label(p({ status: "writing" }), failed), "Try again");
  assert.equal(label(p({ task_status: "blocked" }), none), "Mark fixed");
  assert.equal(label(p({ status: "published" }), none), null);
});
test("drags: never to Published, and Zippie's pieces only from Planned to Writing", () => {
  const mine = p({ status: "writing", assignee_id: "u" });
  assert.equal(canMove(mine, doc, "ready"), true);
  assert.equal(canMove(mine, doc, "planned"), true);
  assert.equal(canMove(mine, doc, "published"), false);
  assert.equal(canMove(p(), none, "writing"), true);
  assert.equal(canMove(p(), none, "ready"), false);
  assert.equal(canMove(p({ status: "writing" }), busy, "planned"), false);
  assert.equal(canMove(p({ status: "published" }), none, "planned"), false);
});
test("a card can be reordered inside its own column, except in Published", () => {
  assert.equal(canMove(p(), none, "planned"), true);
  assert.equal(canMove(p({ status: "writing" }), busy, "writing"), true);
  assert.equal(canMove(p({ status: "published" }), none, "published"), false);
});
test("each shown status has its word and its stored value", () => {
  assert.deepEqual(PIECE_STATUSES.map((s) => s.label), ["Planned", "Writing", "Ready", "Published"]);
  assert.deepEqual(PIECE_STATUSES.map((s) => storedStatus(s.id)), ["planned", "writing", "review", "published"]);
});
test("old words still read", () => {
  assert.deepEqual(["ready", "review", "done", "doing", "todo", "blocked", "needs_attention", "nope"].map(readStatus), ["ready", "ready", "published", "writing", "planned", "attention", "attention", null]);
});
