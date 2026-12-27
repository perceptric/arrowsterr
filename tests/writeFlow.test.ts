import { test } from "node:test";
import assert from "node:assert/strict";
import { isBusy, libraryGroup, stepLabel, writeState } from "../src/lib/writeFlow.ts";

const item = { status: "planned", url: null };
const brief = (status: "generating" | "ready" | "approved" | "failed", step = "done", error: string | null = null) => ({ id: "b1", status, step, error });
const draft = (status: "generating" | "ready" | "failed", step = "done", doc_id: string | null = "d1", error: string | null = null) => ({ id: "dr1", brief_id: "b1", doc_id, status, step, error });

test("a piece with nothing yet offers Write draft (the outline runs first, in the background)", () => {
  assert.deepEqual(writeState({ item, brief: null, draft: null }), { kind: "outline" });
});

test("an outline being made shows its step", () => {
  assert.deepEqual(writeState({ item, brief: brief("generating", "research"), draft: null }), { kind: "busy", label: "Researching" });
  assert.deepEqual(writeState({ item, brief: brief("generating", "writing"), draft: null }), { kind: "busy", label: "Outlining" });
  assert.equal(isBusy(writeState({ item, brief: brief("generating", "research"), draft: null })), true);
});

test("a ready or approved outline with no draft offers Write draft", () => {
  assert.deepEqual(writeState({ item, brief: brief("ready"), draft: null }), { kind: "review", briefId: "b1" });
  assert.deepEqual(writeState({ item, brief: brief("approved"), draft: null }), { kind: "draft", briefId: "b1" });
});

test("a failed outline offers Try again with the reason", () => {
  assert.deepEqual(writeState({ item, brief: brief("failed", "research", "No pages were found."), draft: null }), { kind: "retry", target: "outline", error: "No pages were found.", briefId: "b1" });
  const blank = writeState({ item, brief: brief("failed"), draft: null });
  assert.equal(blank.kind === "retry" && blank.error.length > 0, true);
});

test("a draft being made shows each step", () => {
  const steps: [string, string][] = [
    ["sections", "Writing"],
    ["style", "Editing"],
    ["check", "Checking facts"],
    ["images", "Adding images"],
    ["modules", "Adding blocks"],
    ["save", "Saving"],
  ];
  for (const [step, label] of steps) assert.deepEqual(writeState({ item, brief: brief("approved"), draft: draft("generating", step) }), { kind: "busy", label });
  assert.equal(stepLabel("draft", "something new"), "Writing");
});

test("a ready draft offers Publish content and opens its doc", () => {
  assert.deepEqual(writeState({ item, brief: brief("approved"), draft: draft("ready") }), { kind: "publish", docId: "d1", draftId: "dr1", briefId: "b1" });
});

test("a ready draft shows Adding visuals while its visual agent run is going, then offers Publish", () => {
  const adding = writeState({ item, brief: brief("approved"), draft: { ...draft("ready"), visuals: "running" } });
  assert.deepEqual(adding, { kind: "busy", label: "Adding visuals" });
  assert.equal(isBusy(adding), true, "the screen keeps asking until the run is done");
  assert.equal(libraryGroup(adding), "drafts");
  assert.equal(stepLabel("draft", "visuals"), "Adding visuals");
  assert.equal(writeState({ item, brief: brief("approved"), draft: { ...draft("ready"), visuals: "done" } }).kind, "publish");
});

test("a ready draft whose doc is not saved yet stays busy", () => {
  assert.deepEqual(writeState({ item, brief: brief("approved"), draft: draft("ready", "done", null) }), { kind: "busy", label: "Saving" });
});

test("a failed draft over a ready or approved outline is Try again on the draft", () => {
  for (const s of ["ready", "approved"] as const)
    assert.deepEqual(writeState({ item, brief: brief(s), draft: draft("failed", "check", null, "The sources are gone.") }), { kind: "retry", target: "draft", error: "The sources are gone.", briefId: "b1" });
});

test("a regenerated outline under a failed draft still shows the draft's Try again", () => {
  assert.equal(writeState({ item, brief: brief("generating", "writing"), draft: draft("failed") }).kind, "retry");
});

test("a published piece with its link offers View post, whatever the writer holds", () => {
  const live = { status: "published", url: "https://example.com/post" };
  assert.deepEqual(writeState({ item: live, brief: brief("approved"), draft: draft("ready") }), { kind: "view", url: "https://example.com/post", docId: "d1" });
  assert.deepEqual(writeState({ item: live, brief: null, draft: null }), { kind: "view", url: "https://example.com/post", docId: null });
  assert.deepEqual(writeState({ item: live, brief: brief("generating"), draft: draft("failed") }), { kind: "view", url: "https://example.com/post", docId: "d1" });
});

test("published without a link falls back to the writer's state", () => {
  assert.equal(writeState({ item: { status: "published", url: null }, brief: brief("approved"), draft: draft("ready") }).kind, "publish");
});

test("the Library filter groups each state", () => {
  assert.equal(libraryGroup({ kind: "outline" }), "none");
  assert.equal(libraryGroup({ kind: "busy", label: "Researching" }), "outlines");
  assert.equal(libraryGroup({ kind: "busy", label: "Editing" }), "drafts");
  assert.equal(libraryGroup({ kind: "draft", briefId: "b" }), "outlines");
  assert.equal(libraryGroup({ kind: "review", briefId: "b" }), "outlines");
  assert.equal(libraryGroup({ kind: "publish", docId: "d", draftId: "x", briefId: "b" }), "drafts");
  assert.equal(libraryGroup({ kind: "retry", target: "draft", error: "e", briefId: "b" }), "drafts");
  assert.equal(libraryGroup({ kind: "retry", target: "outline", error: "e", briefId: "b" }), "outlines");
  assert.equal(libraryGroup({ kind: "view", url: "u", docId: null }), "published");
});

test("an outline whose draft didn't start shows why, and Try again starts the draft", () => {
  assert.deepEqual(writeState({ item, brief: brief("approved", "done", "This brand used this month's 10 drafts."), draft: null }), {
    kind: "retry",
    target: "draft",
    error: "This brand used this month's 10 drafts.",
    briefId: "b1",
  });
});

test("a piece whose doc came from outside offers Publish, and the writer's own work still comes first", () => {
  const imported = writeState({ item, brief: null, draft: null, docId: "doc9" });
  assert.deepEqual(imported, { kind: "publish", docId: "doc9", draftId: null, briefId: null });
  assert.equal(libraryGroup(imported), "drafts");
  assert.deepEqual(writeState({ item, brief: brief("generating", "research"), draft: null, docId: "doc9" }), { kind: "busy", label: "Researching" });
  assert.equal(writeState({ item: { status: "published", url: "https://x.com/a" }, brief: null, draft: null, docId: "doc9" }).kind, "view");
});

test("an article someone wrote by hand is published, even after the writer's own draft stopped", () => {
  const own = { kind: "publish", docId: "doc9", draftId: null, briefId: null };
  assert.deepEqual(writeState({ item, brief: brief("approved"), draft: draft("failed", "sections", null, "No reply"), docId: "doc9" }), own);
  assert.deepEqual(writeState({ item, brief: brief("failed", "research", "No pages were found."), draft: null, docId: "doc9" }), own);
  assert.deepEqual(writeState({ item, brief: brief("ready"), draft: null, docId: "doc9" }), own);
  // The writer's own article, from a draft that failed while it was being written again, still offers Try again.
  assert.equal(writeState({ item, brief: brief("approved"), draft: draft("failed", "sections", "d1", "No reply"), docId: "d1" }).kind, "retry");
  // A new draft on its way, or one that's done, comes first.
  assert.equal(writeState({ item, brief: brief("approved"), draft: draft("generating", "sections", null), docId: "doc9" }).kind, "busy");
  assert.deepEqual(writeState({ item, brief: brief("approved"), draft: draft("ready"), docId: "doc9" }), { kind: "publish", docId: "d1", draftId: "dr1", briefId: "b1" });
});

test("a saved error with code in it never reaches the screen, and reads the same on every look", () => {
  const raw = 'Unexpected character "{" at position 25';
  const look = () => writeState({ item, brief: brief("approved"), draft: draft("failed", "style", null, raw) });
  assert.deepEqual(look(), { kind: "retry", target: "draft", error: "Zippie couldn't finish this draft. Try again.", briefId: "b1" });
  assert.deepEqual(look(), look());
});

test("a finished article being planned again is busy, and shows as it was if the plan stops", () => {
  assert.deepEqual(writeState({ item, brief: brief("generating", "research"), draft: draft("ready") }), { kind: "busy", label: "Researching" });
  assert.deepEqual(writeState({ item, brief: brief("generating", "writing"), draft: draft("ready") }), { kind: "busy", label: "Outlining" });
  assert.equal(writeState({ item, brief: brief("failed", "writing", "No reply"), draft: draft("ready") }).kind, "publish");
});
