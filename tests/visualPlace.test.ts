import { test } from "node:test";
import assert from "node:assert/strict";
import type { PmNode } from "../src/lib/docHtml.ts";
import type { Part, PartRef, Placement } from "../src/lib/visuals/types.ts";
import { docParts } from "../src/lib/visuals/parts.ts";
import { applyVisuals, findPart } from "../src/lib/visuals/place.ts";

const doc = (content: PmNode[]): PmNode => ({ type: "doc", content });
const p = (text: string): PmNode => ({ type: "paragraph", content: [{ type: "text", text }] });
const h = (level: number, text: string): PmNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const blocks = (d: PmNode) => d.content ?? [];
const last = (d: PmNode) => blocks(d)[blocks(d).length - 1];
const countImages = (d: PmNode) => blocks(d).filter((b) => b.type === "image").length;
const textOf = (d: PmNode): string => JSON.stringify(d);
const placementFor = (part: PartRef, where: Placement["where"] = { at: "top" }, id = "v1"): Placement => ({
  visual: { id, kind: "screenshot", src: `https://x/${id}.webp`, width: 1200, height: 800 },
  part,
  where,
  alt: "Fin inbox",
  caption: "Fin inbox",
});
const ref = (level: PartRef["level"], text: string, index: number): PartRef => ({ id: "p", level, text, index });
const types = (d: PmNode) => blocks(d).map((b) => b.type);

test("top puts the image right under the heading", () => {
  const d = doc([h(3, "Intercom"), p("Fin answers.")]);
  const out = applyVisuals(d, [placementFor(ref(3, "Intercom", 0))], [], 1);
  assert.equal(out.placed, 1);
  assert.deepEqual(types(out.doc), ["heading", "image", "paragraph"]);
  assert.deepEqual(blocks(out.doc)[1].attrs, {
    src: "https://x/v1.webp", alt: "Fin inbox", title: "Fin inbox", caption: "Fin inbox", visualId: "v1", width: 1200, height: 800,
  });
});
test("after puts the image after the paragraph with the words", () => {
  const d = doc([h(2, "A"), p("First."), p("See the Pricing Page here."), p("Last.")]);
  const out = applyVisuals(d, [placementFor(ref(2, "A", 0), { at: "after", words: "pricing page" })], [], 1);
  assert.deepEqual(types(out.doc), ["heading", "paragraph", "paragraph", "image", "paragraph"]);
});
test("after with no match goes to the end of the part", () => {
  const d = doc([h(2, "A"), p("First."), h(2, "B"), p("x")]);
  const out = applyVisuals(d, [placementFor(ref(2, "A", 0), { at: "after", words: "nope" })], [], 2);
  assert.deepEqual(types(out.doc), ["heading", "paragraph", "image", "heading", "paragraph"]);
});
test("end goes after the part's last block", () => {
  const d = doc([h(2, "A"), p("First."), p("Second."), h(2, "B"), p("x")]);
  const out = applyVisuals(d, [placementFor(ref(2, "A", 0), { at: "end" })], [], 2);
  assert.deepEqual(types(out.doc), ["heading", "paragraph", "paragraph", "image", "heading", "paragraph"]);
});
test("a renamed level still finds the part by text", () => {
  const d = doc([h(3, "Intercom Fin"), p("x")]);
  const out = applyVisuals(d, [placementFor(ref(2, "Intercom Fin", 0))], [], 1);
  assert.equal(out.placed, 1);
  assert.equal(blocks(out.doc)[1].type, "image");
});
test("a renamed heading falls back to position when the heading count is the same", () => {
  const d = doc([h(2, "Zero"), p("a"), h(2, "New"), p("b")]);
  const out = applyVisuals(d, [placementFor(ref(2, "Old", 1))], [], 2);
  assert.equal(out.placed, 1);
  assert.deepEqual(types(out.doc), ["heading", "paragraph", "heading", "image", "paragraph"]);
});
test("no position fallback when the heading count changed", () => {
  const d = doc([h(2, "Zero"), p("a"), h(2, "New"), p("b")]);
  const out = applyVisuals(d, [placementFor(ref(2, "Old", 1))], [], 3);
  assert.equal(out.unplaced, 1);
});
test("the intro is found by level, not position", () => {
  const d = doc([p("Intro."), h(2, "A"), p("x")]);
  const out = applyVisuals(d, [placementFor(ref(0, "intro", -1))], [], 1);
  assert.deepEqual(types(out.doc), ["image", "paragraph", "heading", "paragraph"]);
});
test("findPart: a missing intro is not matched by position", () => {
  const parts: Part[] = docParts(doc([h(2, "A"), p("x")]));
  assert.equal(findPart(parts, ref(0, "intro", -1), 1), null);
});
test("an unknown part goes into Visuals to place at the end, never dropped", () => {
  const d = doc([h(2, "A"), p("x")]);
  const out = applyVisuals(d, [placementFor(ref(2, "Gone", 9))], [], 1);
  assert.equal(out.unplaced, 1);
  assert.equal(last(out.doc).type, "image");
  assert.match(textOf(out.doc), /Visuals to place: these didn't match a heading\./);
});
test("two images never sit back to back", () => {
  const d = doc([h(2, "A"), p("one"), p("two")]);
  const part = ref(2, "A", 0);
  const out = applyVisuals(d, [placementFor(part, { at: "top" }, "v1"), placementFor(part, { at: "top" }, "v2")], [], 1);
  assert.equal(out.placed, 2);
  assert.deepEqual(types(out.doc), ["heading", "image", "paragraph", "image", "paragraph"]);
});
test("a visual already in the doc is skipped (a retried job adds nothing)", () => {
  const d = doc([h(2, "A"), p("x")]);
  const pl = placementFor(ref(2, "A", 0));
  const once = applyVisuals(d, [pl], [], 1).doc;
  const twice = applyVisuals(once, [pl], [], 1);
  assert.equal(twice.placed, 0);
  assert.equal(countImages(twice.doc), 1);
});
test("a person's edit made during the run stays", () => {
  const d = doc([h(2, "A"), p("x"), p("Added by a person.")]);
  const out = applyVisuals(d, [placementFor(ref(2, "A", 0))], [], 1);
  assert.match(textOf(out.doc), /Added by a person\./);
});
test("the input doc is not changed", () => {
  const d = doc([h(2, "A"), p("x")]);
  const before = JSON.stringify(d);
  applyVisuals(d, [placementFor(ref(2, "A", 0))], [], 1);
  assert.equal(JSON.stringify(d), before);
});
test("visual notes go at the top of their part with kind visual", () => {
  const d = doc([h(2, "A"), p("x")]);
  const out = applyVisuals(d, [], [{ part: ref(2, "A", 0), text: "Add a chart here." }], 1);
  const note = blocks(out.doc)[1];
  assert.equal(note.type, "note");
  assert.deepEqual(note.attrs, { kind: "visual" });
  assert.equal(note.content?.[0].type, "paragraph");
  assert.match(textOf(out.doc), /Add a chart here\./);
});
