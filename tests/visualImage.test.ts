// The editor's images (src/lib/visuals/imageNode.ts, src/components/content/VisualImage.ts): a captioned image shows
// as a figure with its caption, and an imported figure keeps its caption (src/lib/draftConvert.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { htmlToDoc } from "../src/lib/draftConvert.ts";
import { figureSpec } from "../src/lib/visuals/imageNode.ts";

test("figureSpec wraps a captioned image in a figure", () => {
  assert.deepEqual(figureSpec({ src: "https://x/a.webp", alt: "A", caption: "Cap", visualId: "v1" }), [
    "figure",
    { class: "aw-fig" },
    ["img", { src: "https://x/a.webp", alt: "A", "data-visual-id": "v1" }],
    ["figcaption", {}, "Cap"],
  ]);
  assert.equal(figureSpec({ src: "https://x/a.webp", alt: "A" })[0], "img");
});

const WIDTH = 1600;
const HEIGHT = 1000;

test("figureSpec writes the size, an empty alt, and a title only when there is no caption", () => {
  assert.deepEqual(figureSpec({ src: "https://x/a.webp", alt: "", width: WIDTH, height: HEIGHT, title: "Old title" }), [
    "img",
    { src: "https://x/a.webp", alt: "", width: WIDTH, height: HEIGHT, title: "Old title" },
  ]);
  const [, , img] = figureSpec({ src: "https://x/a.webp", alt: "A", caption: "Cap", title: "Cap" });
  assert.deepEqual(img, ["img", { src: "https://x/a.webp", alt: "A" }]);
});

test("a blank caption is no caption", () => {
  assert.deepEqual(figureSpec({ src: "https://x/a.webp", alt: "A", caption: "  " }), ["img", { src: "https://x/a.webp", alt: "A" }]);
  assert.deepEqual(figureSpec({ src: "https://x/a.webp", alt: "A", caption: null, visualId: null, width: null }), ["img", { src: "https://x/a.webp", alt: "A" }]);
});

test("an imported figure keeps its caption", () => {
  const doc = htmlToDoc('<figure><img src="https://x/a.webp" alt="A"><figcaption>Cap</figcaption></figure>').content;
  const img = doc.content![0];
  assert.deepEqual([img.type, img.attrs!.alt, img.attrs!.caption], ["image", "A", "Cap"]);
  assert.equal(doc.content!.length, 1, "the caption is not also a paragraph");
});

test("an imported image with no caption has none", () => {
  const doc = htmlToDoc('<figure><img src="https://x/a.webp" alt="A"></figure><p><img src="https://x/b.webp" alt="B"></p>').content;
  assert.deepEqual(
    doc.content!.map((n) => [n.type, n.attrs?.caption ?? null]),
    [
      ["image", null],
      ["image", null],
    ],
  );
});
