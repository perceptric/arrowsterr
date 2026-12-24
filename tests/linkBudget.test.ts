// How many links an article keeps (src/lib/linkBudget.ts). The writer used to cite every fact as a link, so a finished
// draft read as a wall of blue. These run the cap on small drafts and on the recorded articles.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { maxLinks, sourceLinkCap, trimLinks } from "../src/lib/linkBudget.ts";
import { sectionPlain, type Section } from "../src/lib/writerDraft.ts";

const p = (text: string) => ({ type: "p" as const, text, items: [], rows: [] });
const ul = (items: string[]) => ({ type: "ul" as const, text: "", items, rows: [] });
const own = { domain: "acme.com", examples: [] as { name: string; url: string }[] };
const text = (s: Section[]) => JSON.stringify(s);
const urls = (s: Section[]) => [...text(s).matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);

test("common advice keeps its words and loses its link, and a statistic keeps its source", () => {
  const out = trimLinks(
    [{ key: "h2-0", h2: "Replies", blocks: [p("[Reply to every review](https://a.com/tips) within a day. About [35% of guests](https://b.com/study) read replies first.")] }],
    own,
  );
  assert.equal(out.sections[0].blocks[0].text, "Reply to every review within a day. About [35% of guests](https://b.com/study) read replies first.");
  assert.equal(out.dropped, 1);
});

test("a section links one source, and a site is linked once in the whole article", () => {
  const out = trimLinks(
    [
      { key: "h2-0", h2: "One", blocks: [p("It costs [$14 a month](https://a.com/x). Rivals charge [$90](https://b.com/y).")] },
      { key: "h2-1", h2: "Two", blocks: [ul(["Teams save [40% of their time](https://www.a.com/z).", "Some save [55%](https://c.com/w)."])] },
    ],
    own,
  );
  assert.deepEqual(urls(out.sections), ["https://a.com/x", "https://c.com/w"]);
});

test("the brand's own pages stay, once each, and a featured tool links to its own site once", () => {
  const out = trimLinks(
    [
      { key: "h2-0", h2: "1. Attio", blocks: [p("[Attio](https://attio.com) is a CRM. See [our pricing](https://acme.com/pricing)."), p("Try [Attio](https://attio.com/) or read [the prices](https://www.acme.com/pricing).")] },
    ],
    { ...own, examples: [{ name: "Attio", url: "https://attio.com" }] },
  );
  assert.deepEqual(urls(out.sections), ["https://attio.com", "https://acme.com/pricing"]);
});

test("a link over a whole clause shrinks to its number", () => {
  const out = trimLinks([{ key: "h2-0", h2: "Costs", blocks: [p("[Most hotels spend about $1,200 a month on software for reviews](https://a.com/x), so plan for it.")] }], own);
  assert.equal(out.sections[0].blocks[0].text, "Most hotels spend about [$1,200 a month](https://a.com/x) on software for reviews, so plan for it.");
});

test("the words never change, only the links", () => {
  const before: Section[] = [{ key: "h2-0", h2: "A", blocks: [p("**Bold** [one](https://a.com/1) and [two 20%](https://a.com/2)."), { type: "table", text: "", items: [], rows: [["Tool", "Price"], ["[X](https://x.com)", "[$5](https://x.com/p)"]] }] }];
  const bare = (s: Section[]) => text(s).replace(/\[([^\][]+)\]\([^)\s]+\)/g, "$1");
  assert.equal(bare(trimLinks(before, own).sections), bare(before));
});

test("trimming twice changes nothing more", () => {
  const s: Section[] = [{ key: "h2-0", h2: "A", blocks: [p("Prices rose [12%](https://a.com/1) and [9%](https://b.com/1).")] }];
  const once = trimLinks(s, own).sections;
  assert.deepEqual(trimLinks(once, own), { sections: once, dropped: 0 });
});

test("a stat takes the link over plain advice, and an article with no stats still names a few sources", () => {
  const plain = Array.from({ length: 8 }, (_, i) => ({ key: `h2-${i}`, h2: `Part ${i}`, blocks: [p(`Guests like [a quick reply](https://s${i}.com/a).`)] }));
  assert.equal(urls(trimLinks(plain, own).sections).length, 3);
  const one = trimLinks([{ key: "h2-0", h2: "A", blocks: [p("Guests like [a quick reply](https://a.com/1)."), p("Some [62%](https://b.com/1) say so.")] }], own);
  assert.deepEqual(urls(one.sections), ["https://b.com/1"]);
});

test("a page that isn't a saved source never takes a source's place", () => {
  const out = trimLinks([{ key: "h2-0", h2: "A", blocks: [p("About [40%](https://random.org/x) left. It costs [$20](https://a.com/1).")] }], { ...own, sources: ["https://a.com/1"] });
  assert.deepEqual(urls(out.sections), ["https://a.com/1"]);
});

const dir = new URL("./fixtures/writer/baseline/", import.meta.url);
test("the recorded articles come out with a few links each", () => {
  let checked = 0;
  for (const f of readdirSync(dir)) {
    const sections = JSON.parse(readFileSync(new URL(f, dir), "utf8")).sections as Section[] | undefined;
    if (!sections?.length) continue;
    const words = sections.map(sectionPlain).join(" ").split(/\s+/).length;
    const left = urls(trimLinks(sections, { domain: "", examples: [] }).sections).length;
    assert.ok(left <= sourceLinkCap(words), `${f}: ${left} links in ${words} words`);
    assert.ok(left <= maxLinks(words));
    assert.ok(left >= 1, `${f}: an article keeps some of its sources`);
    checked++;
  }
  assert.ok(checked > 0, "no recorded article was read");
});
