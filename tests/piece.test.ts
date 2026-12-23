import assert from "node:assert/strict";
import { test } from "node:test";
import { attention, canMove, nextAction, PIECE_STATUSES, pieceStatus, PLAN_WORDS, planQuery, planWord, readStatus, statusChange, statusUpdate, storedStatus, taskWord, webAddress, writerStopped, writingLine, type PieceLike } from "../src/lib/piece.ts";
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
test("a teammate's piece never offers Zippie's stopped draft again", () => {
  const theirs = (x: Partial<PieceLike> = {}) => p({ assignee_id: "u", ...x });
  const seen = (x: PieceLike) => [attention(x, failed), nextAction(x, failed)?.label ?? null];
  assert.deepEqual(seen(theirs()), [null, "Write"]);
  assert.deepEqual(seen(theirs({ status: "writing" })), [null, "Mark ready"]);
  assert.deepEqual(seen(theirs({ status: "review" })), [null, "Add live link"]);
  // Blocked still counts, with its own reason.
  assert.deepEqual(seen(theirs({ status: "writing", task_status: "blocked", blocked_note: "Waiting on legal" })), ["Waiting on legal", "Mark fixed"]);
  assert.equal(writerStopped(theirs(), failed), false);
  assert.equal(writerStopped(p({ assigned_zippie: true }), failed), true);
  assert.equal(nextAction(theirs(), { kind: "review", briefId: "b" })?.label, "Review outline");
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
test("a status word becomes one stored change", () => {
  assert.deepEqual(statusChange("ready"), { status: "review" });
  assert.deepEqual(statusChange("review"), { status: "review" });
  assert.deepEqual(statusChange("doing"), { status: "writing" });
  assert.deepEqual(statusChange("done"), { status: "review" }); // "done" used to mean approved, so it never marks a piece live
  assert.deepEqual(statusChange("blocked"), { task_status: "blocked" });
  assert.equal(statusChange("nope"), null);
});
test("setting a status clears a block, even when the stored status stays the same", () => {
  const blocked = { status: "writing", task_status: "blocked" };
  assert.deepEqual(statusUpdate("writing", blocked), { status: "writing", task_status: "doing" });
  assert.deepEqual(statusUpdate("ready", { status: "review", task_status: "blocked" }), { status: "review", task_status: "review" });
  assert.deepEqual(statusUpdate("planned", { status: "planned", task_status: "blocked" }), { status: "planned", task_status: "todo" });
  assert.deepEqual(statusUpdate("ready", blocked), { status: "review" });
  assert.deepEqual(statusUpdate("writing", { status: "writing", task_status: "doing" }), { status: "writing" });
  assert.deepEqual(statusUpdate("needs_attention", blocked), { task_status: "blocked" });
  assert.equal(statusUpdate("nope", blocked), null);
});
test("the word the plan reports for a stored piece, never published from done", () => {
  const word = (status: string, task_status: string) => planWord({ status, task_status });
  assert.equal(word("brief", "todo"), "planned");
  assert.equal(word("writing", "doing"), "writing");
  assert.equal(word("review", "done"), "ready");
  assert.equal(word("writing", "blocked"), "needs_attention");
  assert.equal(word("published", "blocked"), "published");
});
test("a status filter finds exactly the pieces that report that word", () => {
  const stored = ["planned", "brief", "writing", "review", "published"];
  const tasks = ["todo", "doing", "review", "blocked", "done"];
  for (const want of PLAN_WORDS) {
    const q = planQuery(want);
    for (const status of stored) {
      for (const task_status of tasks) {
        const found = q.statuses.includes(status) && (q.blocked === null || q.blocked === (task_status === "blocked"));
        assert.equal(found, planWord({ status, task_status }) === want, `${want}: ${status}/${task_status}`);
      }
    }
  }
});
test("history reads a task status as a plan word", () => {
  assert.deepEqual(["todo", "doing", "review", "done", "blocked"].map(taskWord), ["Planned", "Writing", "Ready", "Published", "Needs attention"]);
});
test("the writing line counts the part being written", () => {
  const heads = ["Intro", "One", "Two", "Three"];
  assert.deepEqual(writingLine("Zippie", heads, [{}, {}], "sections"), { line: "Zippie is writing part 3 of 4", at: 2, total: 4 });
  assert.equal(writingLine("Zippie", heads, [{}, {}, {}, {}], "check").line, "Zippie is checking facts");
  assert.equal(writingLine("Zippie", [], [], "research").line, "Zippie is researching");
});
test("the writing line is true at every step the writer has", () => {
  const heads = ["Intro", "One"];
  const line = (step: string, sections: unknown[] = [{}, {}]) => writingLine("Zippie", heads, sections, step);
  // writerBrief.ts: research, writing. writerDraft.ts: the rest. "visuals" is the visual agent, after the draft is saved.
  assert.equal(line("outline", []).line, "Zippie is outlining");
  assert.deepEqual(line("style"), { line: "Zippie is editing", at: 2, total: 2 });
  assert.equal(line("images").line, "Zippie is adding images");
  assert.equal(line("modules").line, "Zippie is adding blocks");
  assert.equal(line("save").line, "Zippie is saving the draft");
  assert.equal(line("visuals").line, "Zippie is adding visuals");
  // A part that isn't written yet can be null, and the last part stays the last until the step moves on.
  assert.deepEqual(line("sections", [{}, null]), { line: "Zippie is writing part 2 of 2", at: 1, total: 2 });
  assert.equal(line("sections").line, "Zippie is writing part 2 of 2");
  assert.equal(writingLine("Zippie", [], [], "sections").line, "Zippie is writing");
  assert.equal(line("a step from next year").line, "Zippie is writing");
});
test("only an http or https address opens", () => {
  assert.equal(webAddress(" https://acme.com/post "), "https://acme.com/post");
  for (const bad of ["javascript:alert(1)", "data:text/html,x", "acme.com/post", "", null]) assert.equal(webAddress(bad), null);
});
