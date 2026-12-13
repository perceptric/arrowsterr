import { test } from "node:test";
import assert from "node:assert/strict";
import type { PmNode } from "../src/lib/docHtml.ts";
import { articleMap, docParts, MAP_CHARS, PART_CHARS } from "../src/lib/visuals/parts.ts";

const doc = (content: PmNode[]): PmNode => ({ type: "doc", content });
const p = (text: string, href?: string): PmNode => ({
  type: "paragraph",
  content: [{ type: "text", text, ...(href ? { marks: [{ type: "link", attrs: { href } }] } : {}) }],
});
const h = (level: number, text: string): PmNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const img = (src: string): PmNode => ({ type: "image", attrs: { src } });

test("parts: intro, H2 and H3 each start a part, in order", () => {
  const parts = docParts(doc([p("Hi there."), h(2, "Best tools"), p("List."), h(3, "Intercom Fin"), p("Fin answers."), h(3, "Zendesk AI"), p("Zendesk.")]));
  assert.deepEqual(parts.map((x) => [x.id, x.level, x.text]), [["p0", 0, "intro"], ["p1", 2, "Best tools"], ["p2", 3, "Intercom Fin"], ["p3", 3, "Zendesk AI"]]);
  assert.deepEqual([parts[2].start, parts[2].end], [3, 5]);
  assert.deepEqual(parts.map((x) => x.index), [-1, 0, 1, 2]); // the intro has no heading, so it is -1
});
test("parts: an article that opens with an H2 has no intro part", () => {
  assert.equal(docParts(doc([h(2, "A"), p("x")]))[0].id, "p0");
  assert.equal(docParts(doc([h(2, "A"), p("x")]))[0].level, 2);
});
test("parts: images in a part are listed as visuals", () => {
  const parts = docParts(doc([h(2, "A"), img("https://x/a.webp"), p("x")]));
  assert.deepEqual(parts[0].visuals, ["https://x/a.webp"]);
});
test("parts: links keep the host without www", () => {
  const parts = docParts(doc([h(2, "A"), p("x", "https://www.intercom.com/fin"), p("y", "https://intercom.com/")]));
  assert.deepEqual(parts[0].links, ["intercom.com"]);
});
test("map: one line per part with words, links and visuals, then each body", () => {
  const m = articleMap(docParts(doc([h(3, "Intercom Fin"), p("Fin costs $0.99.", "https://intercom.com/fin")])), { keyword: "ai support pricing" });
  assert.match(m, /p0 {2}H3 "Intercom Fin" {2}3 words {2}links: intercom\.com {2}visuals: 0/);
  assert.match(m, /## p0\nFin costs \$0\.99\./);
});
test("map: a long part is cut at PART_CHARS with a read_part pointer", () => {
  const m = articleMap(docParts(doc([h(2, "A"), p("w ".repeat(PART_CHARS))])), {});
  assert.match(m, /\[cut: read_part p0\]/);
});
test("map: the whole map is cut at MAP_CHARS and the cut part says so", () => {
  const many = Array.from({ length: 80 }, (_, i) => [h(2, `H${i}`), p("w ".repeat(PART_CHARS))]).flat();
  const m = articleMap(docParts(doc(many)), {});
  assert.ok(m.length <= MAP_CHARS);
  assert.match(m, /\[cut: read_part p\d+\]$/);
});
