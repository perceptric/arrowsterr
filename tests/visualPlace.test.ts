import { test } from "node:test";
import assert from "node:assert/strict";
import type { PmNode } from "../src/lib/docHtml.ts";
import type { Part, PartRef, Placement } from "../src/lib/visuals/types.ts";
import { docParts } from "../src/lib/visuals/parts.ts";
import { applyVisuals, findPart } from "../src/lib/visuals/place.ts";

const H2 = 2;
const H3 = 3;
const H4 = 4;
const IMG_W = 1200;
const IMG_H = 800;
const TWO = 2;
const THREE = 3;
const GONE_INDEX = 9;
const UNPLACED = "Visuals to place:";

const doc = (content: PmNode[]): PmNode => ({ type: "doc", content });
const p = (text: string): PmNode => ({ type: "paragraph", content: [{ type: "text", text }] });
const h = (level: number, text: string): PmNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const blocks = (d: PmNode) => d.content ?? [];
const last = (d: PmNode) => blocks(d)[blocks(d).length - 1];
const countImages = (d: PmNode) => blocks(d).filter((b) => b.type === "image").length;
const textOf = (d: PmNode): string => JSON.stringify(d);
const placementFor = (part: PartRef, where: Placement["where"] = { at: "top" }, id = "v1"): Placement => ({
  visual: { id, kind: "screenshot", src: `https://x/${id}.webp`, width: IMG_W, height: IMG_H },
  part,
  where,
  alt: "Fin inbox",
  caption: "Fin inbox",
});
const ref = (level: PartRef["level"], text: string, index: number, parents: string[] = []): PartRef => ({ id: "p", level, text, index, parents });
const refOf = ({ id, level, text, index, parents }: Part): PartRef => ({ id, level, text, index, parents });
const types = (d: PmNode) => blocks(d).map((b) => b.type);
const LABEL: Record<string, (b: PmNode) => string> = {
  image: (b) => `IMG ${String(b.attrs?.visualId)}`,
  heading: (b) => `H${String(b.attrs?.level)} ${String(b.content?.[0].text)}`,
};
/** The article's blocks as short labels: "H2 Zendesk AI", "IMG v2", "paragraph". */
const outline = (d: PmNode) => blocks(d).map((b) => LABEL[b.type]?.(b) ?? b.type);

// The writer's "best tools" listicle (writerDraft.ts): every tool's H2 has the same H3s under it.
const TOOLS = ["Intercom Fin", "Zendesk AI", "Gorgias"];
const toolSection = (name: string) => [h(H2, name), h(H3, "Overview"), p(`${name} helps teams answer faster.`), h(H3, "Pros"), p("Good."), h(H3, "Cons"), p("Bad."), h(H3, "Pricing"), p(`${name} costs money.`)];
const listicle = (names = TOOLS) => doc([p("Intro."), ...names.flatMap(toolSection)]);
const headingsOf = (d: PmNode) => docParts(d).filter((x) => x.level !== 0).length;
/** A top placement in each tool's Overview, as the agent makes them from the map it read. */
const overviewShots = (d: PmNode) => docParts(d).filter((x) => x.text === "Overview").map((x, i) => placementFor(refOf(x), { at: "top" }, `v${i + 1}`));
/** Each image's tool: the H2 it sits under. */
const toolOfImage = (d: PmNode) =>
  outline(d).reduce(
    (acc, line) => {
      if (line.startsWith("H2 ")) return { ...acc, tool: line.slice("H2 ".length) };
      if (line.startsWith("IMG ")) return { ...acc, out: { ...acc.out, [line.slice("IMG ".length)]: acc.tool } };
      return acc;
    },
    { tool: "", out: {} as Record<string, string> },
  ).out;
/** The label just after the first one equal to `line`. */
const after = (d: PmNode, line: string) => outline(d)[outline(d).indexOf(line) + 1];

test("top puts the image right under the heading", () => {
  const d = doc([h(H3, "Intercom"), p("Fin answers.")]);
  const out = applyVisuals(d, [placementFor(ref(H3, "Intercom", 0))], [], 1);
  assert.equal(out.placed, 1);
  assert.deepEqual(types(out.doc), ["heading", "image", "paragraph"]);
  assert.deepEqual(blocks(out.doc)[1].attrs, {
    src: "https://x/v1.webp", alt: "Fin inbox", title: "Fin inbox", caption: "Fin inbox", visualId: "v1", width: IMG_W, height: IMG_H,
  });
});
test("after puts the image after the paragraph with the words", () => {
  const d = doc([h(H2, "A"), p("First."), p("See the Pricing Page here."), p("Last.")]);
  const out = applyVisuals(d, [placementFor(ref(H2, "A", 0), { at: "after", words: "pricing page" })], [], 1);
  assert.deepEqual(types(out.doc), ["heading", "paragraph", "paragraph", "image", "paragraph"]);
});
test("after with no match goes to the end of the part", () => {
  const d = doc([h(H2, "A"), p("First."), h(H2, "B"), p("x")]);
  const out = applyVisuals(d, [placementFor(ref(H2, "A", 0), { at: "after", words: "nope" })], [], TWO);
  assert.deepEqual(types(out.doc), ["heading", "paragraph", "image", "heading", "paragraph"]);
});
test("end goes after the part's last block", () => {
  const d = doc([h(H2, "A"), p("First."), p("Second."), h(H2, "B"), p("x")]);
  const out = applyVisuals(d, [placementFor(ref(H2, "A", 0), { at: "end" })], [], TWO);
  assert.deepEqual(types(out.doc), ["heading", "paragraph", "paragraph", "image", "heading", "paragraph"]);
});
test("a renamed level still finds the part by text", () => {
  const d = doc([h(H3, "Intercom Fin"), p("x")]);
  const out = applyVisuals(d, [placementFor(ref(H2, "Intercom Fin", 0))], [], 1);
  assert.equal(out.placed, 1);
  assert.equal(blocks(out.doc)[1].type, "image");
});
test("a renamed heading falls back to position when the heading count is the same", () => {
  const d = doc([h(H2, "Zero"), p("a"), h(H2, "New"), p("b")]);
  const out = applyVisuals(d, [placementFor(ref(H2, "Old", 1))], [], TWO);
  assert.equal(out.placed, 1);
  assert.deepEqual(types(out.doc), ["heading", "paragraph", "heading", "image", "paragraph"]);
});
test("no position fallback when the heading count changed", () => {
  const d = doc([h(H2, "Zero"), p("a"), h(H2, "New"), p("b")]);
  const out = applyVisuals(d, [placementFor(ref(H2, "Old", 1))], [], THREE);
  assert.equal(out.unplaced, 1);
});
test("the intro is found by level, not position", () => {
  const d = doc([p("Intro."), h(H2, "A"), p("x")]);
  const out = applyVisuals(d, [placementFor(ref(0, "intro", -1))], [], 1);
  assert.deepEqual(types(out.doc), ["image", "paragraph", "heading", "paragraph"]);
});
test("findPart: a missing intro is not matched by position", () => {
  const parts: Part[] = docParts(doc([h(H2, "A"), p("x")]));
  assert.equal(findPart(parts, ref(0, "intro", -1), 1), null);
});
test("an unknown part goes into Visuals to place at the end, never dropped", () => {
  const d = doc([h(H2, "A"), p("x")]);
  const out = applyVisuals(d, [placementFor(ref(H2, "Gone", GONE_INDEX))], [], 1);
  assert.equal(out.unplaced, 1);
  assert.equal(last(out.doc).type, "image");
  assert.ok(textOf(out.doc).includes(UNPLACED));
});
test("two images never sit back to back", () => {
  const d = doc([h(H2, "A"), p("one"), p("two")]);
  const part = ref(H2, "A", 0);
  const out = applyVisuals(d, [placementFor(part, { at: "top" }, "v1"), placementFor(part, { at: "top" }, "v2")], [], 1);
  assert.equal(out.placed, TWO);
  assert.deepEqual(types(out.doc), ["heading", "image", "paragraph", "image", "paragraph"]);
});
const img = (id: string): PmNode => ({ type: "image", attrs: { src: `https://x/${id}.webp`, visualId: id } });
/** True when no two images sit next to each other anywhere in the article. */
const noTwoInARow = (d: PmNode) => types(d).every((t, i, all) => !(t === "image" && all[i + 1] === "image"));
test("two images never sit back to back: an image after the next paragraph moves on past it", () => {
  // Moving past the paragraph after the old image would put it right before the next one.
  const d = doc([h(H2, "A"), img("old1"), p("one"), img("old2"), p("two")]);
  const out = applyVisuals(d, [placementFor(ref(H2, "A", 0), { at: "top" })], [], 1);
  assert.equal(out.placed, 1);
  assert.ok(noTwoInARow(out.doc), outline(out.doc).join(" | "));
});
test("two images never sit back to back: two placed at the end of one part", () => {
  const d = doc([h(H2, "A"), p("one"), p("two"), h(H2, "B"), p("x")]);
  const part = ref(H2, "A", 0);
  const out = applyVisuals(d, [placementFor(part, { at: "end" }, "v1"), placementFor(part, { at: "end" }, "v2")], [], TWO);
  assert.equal(out.placed, TWO);
  assert.ok(noTwoInARow(out.doc), outline(out.doc).join(" | "));
  assert.deepEqual(outline(out.doc).slice(0, outline(out.doc).indexOf("H2 B")), ["H2 A", "paragraph", "IMG v2", "paragraph", "IMG v1"]);
});
test("two images never sit back to back: a part with no room left sends the image to Visuals to place", () => {
  const d = doc([h(H2, "A"), img("old"), h(H2, "B"), p("x")]);
  const out = applyVisuals(d, [placementFor(ref(H2, "A", 0), { at: "top" })], [], TWO);
  assert.deepEqual([out.placed, out.unplaced], [0, 1]);
  assert.equal(last(out.doc).attrs?.visualId, "v1");
  assert.ok(textOf(out.doc).includes(UNPLACED));
});
test("a visual already in the doc is skipped (a retried job adds nothing)", () => {
  const d = doc([h(H2, "A"), p("x")]);
  const pl = placementFor(ref(H2, "A", 0));
  const once = applyVisuals(d, [pl], [], 1).doc;
  const twice = applyVisuals(once, [pl], [], 1);
  assert.equal(twice.placed, 0);
  assert.equal(countImages(twice.doc), 1);
});
test("a person's edit made during the run stays", () => {
  const d = doc([h(H2, "A"), p("x"), p("Added by a person.")]);
  const out = applyVisuals(d, [placementFor(ref(H2, "A", 0))], [], 1);
  assert.ok(textOf(out.doc).includes("Added by a person."));
});
test("the input doc is not changed", () => {
  const d = doc([h(H2, "A"), p("x")]);
  const before = JSON.stringify(d);
  applyVisuals(d, [placementFor(ref(H2, "A", 0))], [], 1);
  assert.equal(JSON.stringify(d), before);
});
test("visual notes go at the top of their part with kind visual", () => {
  const d = doc([h(H2, "A"), p("x")]);
  const out = applyVisuals(d, [], [{ part: ref(H2, "A", 0), text: "Add a chart here." }], 1);
  const note = blocks(out.doc)[1];
  assert.equal(note.type, "note");
  assert.deepEqual(note.attrs, { kind: "visual" });
  // The note node holds inline text (writerNodes.ts Note: content "inline*"), never a paragraph.
  assert.deepEqual(note.content, [{ type: "text", text: "Add a chart here." }]);
});

// ─────────────── repeated headings ───────────────
test("repeated H3s under each tool: each tool's image lands under its own Overview", () => {
  const d = listicle();
  const out = applyVisuals(d, overviewShots(d), [], headingsOf(d));
  assert.equal(out.placed, TOOLS.length);
  assert.deepEqual(toolOfImage(out.doc), { v1: "Intercom Fin", v2: "Zendesk AI", v3: "Gorgias" });
  assert.equal(after(out.doc, "H2 Intercom Fin"), "H3 Overview");
  assert.equal(after(out.doc, "H3 Overview"), "IMG v1");
});
test("repeated H3s: a tool added during the run doesn't shift the others' images", () => {
  const read = listicle();
  const placements = overviewShots(read);
  const now = listicle(["Intercom Fin", "Help Scout", "Zendesk AI", "Gorgias"]);
  const out = applyVisuals(now, placements, [], headingsOf(read));
  assert.deepEqual(toolOfImage(out.doc), { v1: "Intercom Fin", v2: "Zendesk AI", v3: "Gorgias" });
});
test("repeated H3s under a renamed tool: the nearest one by position wins", () => {
  const read = listicle();
  const placements = overviewShots(read);
  // A person renamed Zendesk AI and added a section at the top while the run worked.
  const now = doc([h(H2, "Before you pick"), p("Read this first."), ...blocks(listicle(["Intercom Fin", "Zendesk", "Gorgias"]))]);
  const out = applyVisuals(now, placements, [], headingsOf(read));
  assert.deepEqual(toolOfImage(out.doc), { v1: "Intercom Fin", v2: "Zendesk", v3: "Gorgias" });
});
test("repeated H4s under different H3s of one H2 are told apart by the H3", () => {
  const d = doc([h(H2, "Tools"), h(H3, "Intercom"), p("Intercom is good."), h(H4, "Pricing"), p("Intercom costs $29."), h(H3, "Zendesk"), p("Zendesk is good."), h(H4, "Pricing"), p("Zendesk costs $55.")]);
  const zendeskPricing = docParts(d).filter((x) => x.text === "Pricing")[1];
  const out = applyVisuals(d, [placementFor(refOf(zendeskPricing), { at: "end" })], [], headingsOf(d));
  assert.equal(last(out.doc).attrs?.visualId, "v1");
});
