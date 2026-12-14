import { test } from "node:test";
import assert from "node:assert/strict";
import type { PmNode } from "../src/lib/docHtml.ts";
import { articleMap, docParts, MAP_CHARS, PART_CHARS } from "../src/lib/visuals/parts.ts";

const H2 = 2;
const H3 = 3;
const H4 = 4;
const THIRD = 2; // parts[2]: the third part
const THIRD_START = 3; // its heading's block
const THIRD_END = 5; // the next heading's block
const THIRD_HEADING = 2; // the fourth part's heading is the article's third
const MANY_PARTS = 80;
const CUT = "[cut: read_part p";

const doc = (content: PmNode[]): PmNode => ({ type: "doc", content });
const p = (text: string, href?: string): PmNode => ({
  type: "paragraph",
  content: [{ type: "text", text, ...(href ? { marks: [{ type: "link", attrs: { href } }] } : {}) }],
});
const h = (level: number, text: string): PmNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const img = (src: string): PmNode => ({ type: "image", attrs: { src } });
const lastLine = (s: string) => s.slice(s.lastIndexOf("\n") + 1);

test("parts: intro, H2 and H3 each start a part, in order", () => {
  const parts = docParts(doc([p("Hi there."), h(H2, "Best tools"), p("List."), h(H3, "Intercom Fin"), p("Fin answers."), h(H3, "Zendesk AI"), p("Zendesk.")]));
  assert.deepEqual(parts.map((x) => [x.id, x.level, x.text]), [["p0", 0, "intro"], ["p1", H2, "Best tools"], ["p2", H3, "Intercom Fin"], ["p3", H3, "Zendesk AI"]]);
  assert.deepEqual([parts[THIRD].start, parts[THIRD].end], [THIRD_START, THIRD_END]);
  assert.deepEqual(parts.map((x) => x.index), [-1, 0, 1, THIRD_HEADING]); // the intro has no heading, so it is -1
});
test("parts: an article that opens with an H2 has no intro part", () => {
  assert.equal(docParts(doc([h(H2, "A"), p("x")]))[0].id, "p0");
  assert.equal(docParts(doc([h(H2, "A"), p("x")]))[0].level, H2);
});
test("parts: images in a part are listed as visuals", () => {
  const parts = docParts(doc([h(H2, "A"), img("https://x/a.webp"), p("x")]));
  assert.deepEqual(parts[0].visuals, ["https://x/a.webp"]);
});
test("parts: links keep the host without www", () => {
  const parts = docParts(doc([h(H2, "A"), p("x", "https://www.intercom.com/fin"), p("y", "https://intercom.com/")]));
  assert.deepEqual(parts[0].links, ["intercom.com"]);
});
test("parts: each part knows the headings it sits under, outermost first", () => {
  const parts = docParts(doc([p("Hi."), h(H2, "Tools"), h(H3, "Intercom"), h(H4, "Pricing"), p("x"), h(H3, "Zendesk"), h(H2, "FAQ"), h(H4, "Is it free?")]));
  assert.deepEqual(parts.map((x) => [x.text, x.parents]), [["intro", []], ["Tools", []], ["Intercom", ["Tools"]], ["Pricing", ["Tools", "Intercom"]], ["Zendesk", ["Tools"]], ["FAQ", []], ["Is it free?", ["FAQ"]]]);
});
test("map: one line per part with words, links and visuals, then each body", () => {
  const m = articleMap(docParts(doc([h(H3, "Intercom Fin"), p("Fin costs $0.99.", "https://intercom.com/fin")])), { keyword: "ai support pricing" });
  assert.ok(m.includes('p0  H3 "Intercom Fin"  3 words  links: intercom.com  visuals: 0'), m);
  assert.ok(m.includes("## p0\nFin costs $0.99."), m);
});
test("map: a long part is cut at PART_CHARS with a read_part pointer", () => {
  const m = articleMap(docParts(doc([h(H2, "A"), p("w ".repeat(PART_CHARS))])), {});
  assert.ok(m.includes(`${CUT}0]`));
});
test("map: the whole map is cut at MAP_CHARS and the cut part says so", () => {
  const many = Array.from({ length: MANY_PARTS }, (_, i) => [h(H2, `H${i}`), p("w ".repeat(PART_CHARS))]).flat();
  const m = articleMap(docParts(doc(many)), {});
  assert.ok(m.length <= MAP_CHARS);
  assert.ok(lastLine(m).startsWith(CUT) && m.endsWith("]"), lastLine(m));
});
test("parts: seen collects each image's src, alt and caption, empty when missing", () => {
  const withAll: PmNode = { type: "image", attrs: { src: "https://x/a.webp", alt: "Chart A", caption: "Source A" } };
  const parts = docParts(doc([h(H2, "A"), withAll, img("https://x/b.webp"), p("x")]));
  assert.deepEqual(parts[0].seen, [
    { src: "https://x/a.webp", alt: "Chart A", caption: "Source A" },
    { src: "https://x/b.webp", alt: "", caption: "" },
  ]);
  assert.deepEqual(parts[0].visuals, ["https://x/a.webp", "https://x/b.webp"]);
});
test("map: lists images already in the article before the bodies, and only when there are some", () => {
  const withImg: PmNode = { type: "image", attrs: { src: "https://x/a.webp", alt: "A".repeat(250), caption: "Source A" } };
  const m = articleMap(docParts(doc([h(H2, "A"), withImg, p("Body.")])), {});
  assert.ok(m.includes(`Already in the article:\np0  "${"A".repeat(200)}"  caption: Source A`), m);
  assert.ok(!m.includes("A".repeat(201)));
  assert.ok(m.indexOf("Already in the article:") < m.indexOf("## p0"));
  assert.ok(!articleMap(docParts(doc([h(H2, "A"), p("Body.")])), {}).includes("Already in the article"));
});
