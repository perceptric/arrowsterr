// How a finished article is laid out (src/lib/writerFormat.ts). The faults here came from real drafts: lines leading
// into nothing, one-item lists, the same table twice, an FAQ that repeats the article, images in a stack.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { docToHtml, type PmNode } from "../src/lib/docHtml.ts";
import { layoutSlips } from "../src/lib/draftScore.ts";
import type { WriterBrief } from "../src/lib/writerBrief.ts";
import { applyCheck, buildDoc, inlineNodes, inlinePlain, sectionNodes, type Block, type Section } from "../src/lib/writerDraft.ts";
import { countedTitle, layOut, leadsKept, looseLines, miscount, openQuote } from "../src/lib/writerFormat.ts";
import type { PlacedImage } from "../src/lib/writerImageTypes.ts";
import { markdownBlocks, mendFixes, mendPrompt } from "../src/lib/writerSamples.ts";

const section = (md: string, h2 = "Part", key = "h2-0"): Section => ({ key, h2, blocks: markdownBlocks(md) });
const laid = (md: string) => layOut([section(md)], "acme.com")[0].blocks;
const shape = (blocks: Block[]) => blocks.map((b) => [b.type, b.items.length || b.rows.length || b.text]);

test("a line that leads into nothing goes, and a list of one is a paragraph", () => {
  assert.deepEqual(shape(laid("Replies matter. These are the parts:\n\n### Tone\n\nStay calm.")), [["p", "Replies matter."], ["h3", "Tone"], ["p", "Stay calm."]]);
  assert.deepEqual(shape(laid("Here's one idea:\n\n- Thank the guest.\n\n### Empty one\n\n### Full\n\nText.")), [["p", "Here's one idea:"], ["p", "Thank the guest."], ["h3", "Full"], ["p", "Text."]]);
  // Numbered steps with text between them count on, and stay a list.
  const steps = laid("1. Open the review.\n\nRead it twice.\n\n2. Write back.");
  assert.deepEqual(steps.map((b) => [b.type, b.start]), [["ol", undefined], ["p", undefined], ["ol", 2]]);
});

test("a page is linked once, and the words stay", () => {
  const out = layOut([section("See [the guide](https://a.com/x) first."), section("Then [the guide](https://www.a.com/x/) again, and [prices](https://a.com/y).", "Two", "h2-1")], "acme.com");
  assert.equal(out[1].blocks[0].text, "Then the guide again, and [prices](https://a.com/y).");
});

test("the FAQ drops questions the article has as headings, and hands its closing line to the article", () => {
  const out = layOut(
    [section("Text.\n\n### How long should a reply be?\n\nShort.", "What is a review reply?"), section("### What is a review reply?\n\nA reply.\n\n### Is it free?\n\nYes.\n\n[Try Acme](https://acme.com/start) on your next review.", "Frequently asked questions", "faq")],
    "acme.com",
  );
  assert.deepEqual(shape(out[1].blocks), [["h3", "Is it free?"], ["p", "Yes."]]);
  assert.match(out[0].blocks.at(-1)!.text, /^\[Try Acme\]/);
});

test("a count that doesn't match its list and a quote left open are found, and an inch mark isn't one", () => {
  const [p, list] = markdownBlocks("Every reply has five parts:\n\n- Thanks\n- Reason\n- Fix");
  assert.equal(miscount(p, list), "five parts");
  assert.ok(openQuote('Say "thank you for telling us.'));
  assert.ok(openQuote("Say “thank you for telling us."));
  assert.ok(!openQuote('A 27" screen, and "a quote".'));
});

test("the lines around a cut get new words, and a line that can't stay goes without them", () => {
  const before = [section("Every good reply has five parts:\n\n- Thanks\n- Reason\n- Fix\n\nGuests wait 3 days. That's too long.")];
  const cut = new Set(["0.0.0", "0.2.0"]);
  const leads = leadsKept(before, cut);
  assert.deepEqual([...leads], ["0.0.0"], "its list stays, so it needs new words");
  const after = applyCheck(before, [{ id: "0.2.0", why: "no source" }], { urls: [], domain: "acme.com" }).sections;
  const loose = looseLines(before, cut, after, leads);
  assert.deepEqual(loose.map((l) => [l.id, l.must]), [["0.0.0", true], ["0.2.0", false]]);
  assert.match(mendPrompt(after, loose), /0\.0\.0: Every good reply has five parts:/);
  const said = { lines: [{ id: "0.0.0", text: "A good reply has a few parts:" }, { id: "0.2.0", text: "A 9 day wait is too long." }] };
  const known = "Thanks, reason, fix";
  assert.deepEqual(mendFixes(said, loose, after, known).map((f) => [f.id, f.fix]), [["0.0.0", "A good reply has a few parts:"]], "9 is in no source, so that line stays as it was");
  assert.deepEqual(mendFixes(null, loose, after, known).map((f) => [f.id, f.fix]), [["0.0.0", ""]]);
});

test("a title counts the options the article ended up with", () => {
  const opts = ["1. HubSpot", "2. Attio", "How to pick"].map((h, i) => section("Text.", h, `h2-${i}`));
  assert.equal(countedTitle("9 Best CRMs in 2026", opts), "2 Best CRMs in 2026");
  assert.equal(countedTitle("The Best CRMs in 2026", opts), "The Best CRMs in 2026");
});

test("bold, links, code and italics nest, and signs that aren't Markdown stay", () => {
  assert.deepEqual(inlineNodes("**[Acme](https://a.com)**").map((n) => n.marks?.map((m) => m.type)), [["bold", "link"]]);
  assert.equal(inlinePlain("Use `npm run` on **every *new* site**, _soon_."), "Use npm run on every new site, soon.");
  assert.equal(inlinePlain("2 * 3 and snake_case_name"), "2 * 3 and snake_case_name");
});

const pic = (n: number): PlacedImage => ({ placement: "Part", kind: "screenshot", src: `https://cdn/${n}.jpg`, alt: `Picture ${n}`, width: 1600, height: 1000 }) as PlacedImage;
const brief = { titles: ["T"], h1: "T", metaDescription: "", slug: "t", images: [], modules: [], outline: [], entities: [] } as unknown as WriterBrief;

test("images spread through a section, never between a line and its list", () => {
  const doc = buildDoc(brief, [section("One.\n\nPick from these:\n\n- A\n- B\n\nTwo.\n\nThree.")], [], { placed: [pic(1), pic(2)], missing: [], featured: null });
  assert.deepEqual((doc.content.content as { type: string }[]).map((n) => n.type), ["heading", "paragraph", "image", "paragraph", "bulletList", "paragraph", "image", "paragraph"]);
});

test("the published HTML has a table head, tight list items and a numbered list's own start", () => {
  const html = docToHtml({ type: "doc", content: sectionNodes(section("| Plan | Price |\n|---|---|\n| Free | $0 |\n\nThen:\n\n3. Open it.\n4. Save it.\n\n```\nHi Sam,\nThanks for the visit.\n```")) } as never);
  assert.match(html, /<thead><tr><th[^>]*>Plan<\/th><th[^>]*>Price<\/th><\/tr><\/thead><tbody>/);
  assert.match(html, /<ol start="3"><li>Open it\.<\/li><li>Save it\.<\/li><\/ol>/);
  assert.match(html, /<blockquote><p>Hi Sam,<\/p><p>Thanks for the visit\.<\/p><\/blockquote>/);
});

// ─────────────── the recorded articles ───────────────
const DIR = new URL("./fixtures/writer/baseline/", import.meta.url);

// Recorded with half a link in it, from before a name like "A. O. Smith" stayed in one sentence.
const KNOWN: Record<string, string[]> = { "tankless-vs-tank.json": ["Markdown signs left in the text"] };

test("20 recorded articles come out laid out right, with every heading, and the same on a second run", () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith(".json") && f !== "summary.json");
  assert.equal(files.length, 20);
  for (const f of files) {
    const a = JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as { sections: Section[]; brief: WriterBrief };
    const out = layOut(a.sections, "example.com");
    assert.deepEqual(layoutSlips({ type: "doc", content: out.flatMap(sectionNodes) } as PmNode).map((l) => l.why), KNOWN[f] ?? [], f);
    assert.deepEqual(layOut(out, "example.com"), out, `${f} again`);
    const urls = JSON.stringify(out).match(/\[[^\]]+\]\(([^)\s]+)\)/g) ?? [];
    assert.equal(new Set(urls.map((u) => u.replace(/^.*\]\(|\/?\)$/g, ""))).size, urls.length, `${f} links a page twice`);
    const heads = (s: Section[]) => s.filter((x) => x.key !== "faq").map((x) => x.h2);
    assert.deepEqual(heads(out), heads(a.sections), f);
  }
});
