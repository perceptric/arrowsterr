// Fixing products (docs/store-skills-plan.md): what Zippie may write, applying it, undoing it, and what to fix first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyChange, changesFrom, htmlProblem, linesOf, undoChange, type Store, type StoreChange, type StoreItem } from "../src/lib/storeEdit.ts";
import { fits, problemsOf, rankFixes, sinceFix } from "../src/lib/storeFixes.ts";
import type { DailyRow } from "../src/lib/shopNumbers.ts";

const ALL = ["description", "faq", "meta", "type", "barcode", "alt"] as const;
const OLD = '<p class="lead">A light shoe.</p>\n<img src="https://cdn.shop/a.jpg" width="400">';
const item = (over: Partial<StoreItem> = {}): StoreItem => ({
  kind: "product",
  id: "gid://shopify/Product/1",
  title: "Trail Shoe",
  url: "https://shop.com/products/trail-shoe",
  html: OLD,
  seo: { title: "Trail Shoe", description: "" },
  type: "",
  images: [{ id: "m1", src: "https://cdn.shop/a.jpg", alt: "" }, { id: "m2", src: "https://cdn.shop/b.jpg", alt: "Blue shoe" }],
  variants: [{ id: "v1", title: "Size 8", barcode: "" }, { id: "v2", title: "Size 9", barcode: "4006381333931" }],
  ...over,
});

/** A store in memory. tidy: what the store does to the HTML it saves. */
function fakeStore(start: StoreItem, tidy = (h: string) => h) {
  const now = structuredClone(start);
  const writes: string[] = [];
  const store: Store = {
    fields: { product: [...ALL], collection: ["description", "meta"] },
    read: async () => structuredClone(now),
    write: async (_k, _id, p) => {
      writes.push(Object.keys(p).join("+"));
      if (p.html !== undefined) now.html = tidy(p.html);
      if (p.seo) now.seo = p.seo;
      if (p.type !== undefined) now.type = p.type;
      for (const b of p.barcodes ?? []) now.variants.find((v) => v.id === b.id)!.barcode = b.barcode;
      for (const a of p.alts ?? []) now.images.find((i) => i.id === a.id)!.alt = a.alt;
      return p.html === undefined ? null : now.html;
    },
  };
  return { store, now, writes };
}
const asChanges = (i: StoreItem, edits: Parameters<typeof changesFrom>[1]): StoreChange[] => changesFrom(i, edits, [...ALL]).map((c) => ({ target_type: i.kind, target_id: i.id, field: c.field, before: c.before, after: c.after }));

const NEW = '<p class="lead">A light shoe for rocky trails.</p>\n<h2>Fit</h2><ul><li>True to size</li></ul><p><a href="https://shop.com/pages/sizes">Size guide</a></p>\n<img src="https://cdn.shop/a.jpg" width="400">';
const FAQ = [{ question: "Is it waterproof?", answer: "Yes. It has a Gore-Tex lining that keeps water out." }, { question: "Does it run small?", answer: "No. Most people wear the size they usually buy." }];

test("a product fix goes on and comes off, leaving the product exactly as it was", async () => {
  const start = item();
  const { store, now, writes } = fakeStore(start, (h) => h.replace(/<ul>\n?/g, "<ul>\n"));
  const changes = asChanges(start, { description_html: NEW, faq: FAQ, seo_description: "A trail shoe with a Gore-Tex lining.", product_type: "Trail shoes", barcodes: [{ variant_id: "v1", barcode: "0 12345 67890 5" }], pictures: [{ id: "m1", alt: "Grey trail shoe on a rock" }] });
  assert.deepEqual(changes.map((c) => c.field), ["description", "meta", "type", "barcode", "alt", "faq"]);
  const done: StoreChange[] = [];
  for (const c of changes) done.push({ ...c, ...(await applyChange(store, c)) });
  assert.match(now.html, /rocky trails[\s\S]*Frequently asked questions[\s\S]*Is it waterproof\?/);
  assert.equal(now.variants[0].barcode, "012345678905");
  assert.equal(now.seo?.title, "Trail Shoe", "the title it had stays");
  assert.deepEqual(writes, ["html", "seo", "type", "barcodes", "alts", "html"], "each write sends one part");
  for (const c of done.reverse()) await undoChange(store, c);
  assert.deepEqual(now, start);
});

test("a part someone changed meanwhile is left alone, on apply and on undo", async () => {
  const start = item();
  const { store, now } = fakeStore(start);
  const [d, m] = asChanges(start, { description_html: NEW, seo_description: "New words" });
  now.html = `${OLD}<p>Sale ends Friday.</p>`;
  await assert.rejects(applyChange(store, d), /Someone changed this/);
  const done = { ...m, ...(await applyChange(store, m)) };
  now.seo = { title: "Mine", description: "Mine too" };
  await assert.rejects(undoChange(store, done), /Someone edited this/);
  assert.equal(now.seo.title, "Mine");
  assert.match(now.html, /Sale ends Friday/);
});

test("an FAQ goes after whatever the description is now, and never twice", async () => {
  const start = item();
  const { store, now } = fakeStore(start);
  const [f] = asChanges(start, { faq: FAQ });
  now.html = "<p>Rewritten by the owner.</p>";
  await applyChange(store, f);
  assert.match(now.html, /^<p>Rewritten by the owner\.<\/p>\n<h2>Frequently asked questions/);
  await assert.rejects(applyChange(store, f), /already has an FAQ/);
  assert.throws(() => changesFrom(item({ html: now.html }), { faq: FAQ }, [...ALL]), /already has an FAQ/);
});

test("new descriptions carry no code, and keep the pictures and markup that were there", () => {
  assert.equal(htmlProblem(NEW, OLD), null);
  for (const bad of ['<p onclick="x()">Hi</p>', "<script>alert(1)</script>", '<a href="javascript:alert(1)">x</a>', '<iframe src="https://evil.com"></iframe>', '<img src="https://other.com/x.jpg" onerror="x">', "<p>Hi</p><svg/onload=alert(1)>", "<p>Hi</p><script src=//x", '<a href="https://ok.com" style="position:fixed">x</a>'])
    assert.ok(htmlProblem(`${bad}<img src="https://cdn.shop/a.jpg" width="400">`, OLD), bad);
  assert.match(htmlProblem("<p>Only words</p>", OLD) ?? "", /Keep the pictures.*a\.jpg/);
  const video = '<iframe src="https://youtube.com/embed/1" allowfullscreen></iframe>';
  assert.equal(htmlProblem(`<p>New</p>${video}`, `<p>Old</p>${video}`), null, "a video that was there may stay");
  assert.equal(htmlProblem("<p>Weighs < 200 g &amp; packs small</p>", ""), null);
});

test("only real, missing barcodes and known pictures are taken", () => {
  assert.throws(() => changesFrom(item(), { barcodes: [{ variant_id: "v1", barcode: "012345678901" }] }, [...ALL]), /isn't a real barcode/);
  assert.throws(() => changesFrom(item(), { barcodes: [{ variant_id: "v2", barcode: "012345678905" }] }, [...ALL]), /already has a barcode/);
  assert.throws(() => changesFrom(item(), { pictures: [{ id: "zz", alt: "x" }] }, [...ALL]), /No picture has the id/);
  assert.throws(() => changesFrom(item(), { product_type: "Shoes" }, ["description"]), /can't be changed/);
  assert.deepEqual(changesFrom(item({ type: "Shoes" }), { product_type: "Shoes" }, [...ALL]), [], "the same words are no change");
});

test("HTML reads as lines, with links and lists shown", () => {
  assert.deepEqual(linesOf('<h2>Fit</h2><ul><li>True &amp; tested</li></ul><p>See <a href="https://x.com/s">sizes</a>.<br>Bye</p>'), ["Fit", "• True & tested", "See sizes (https://x.com/s).", "Bye"]);
});

// ─────────────── What to fix first ───────────────

const facts = (over = {}) => ({ words: 200, faqs: 3, seo_description: true, pictures: 2, no_alt: 0, no_barcode: 0, ...over });
const row = (prompt_id: string, day: string, card_runs: number, products: Record<string, number>): DailyRow => ({ day, engine: "gpt", prompt_id, runs: card_runs, card_runs, cards: card_runs * 3, stats: { you: { runs: 0, cards: 0, pos: 0, vis: 0 }, products: Object.fromEntries(Object.entries(products).map(([k, runs]) => [k, { runs, cards: runs, pos: runs, vis: runs }])), rivals: {}, stores: {}, flags: {}, sources: {} } });

test("products are listed by the answers they miss", () => {
  const products = [
    { id: "a", title: "Alpha", url: null, type: "Trail Shoes", in_stock: true, facts: facts({ words: 12, faqs: 0 }) },
    { id: "b", title: "Beta", url: null, type: "Socks", in_stock: true, facts: facts({ faqs: 0 }) },
    { id: "c", title: "Gamma", url: null, type: "Socks", in_stock: true, facts: facts() },
    { id: "d", title: "Delta", url: null, type: null, in_stock: true, facts: null },
  ];
  const prompts = [{ id: "q1", prompt: "best trail shoes", category: "trail shoes" }, { id: "q2", prompt: "best hiking socks", category: "Socks" }];
  const r = rankFixes(products, prompts, [row("q1", "2026-12-01", 20, { a: 15 }), row("q2", "2026-12-01", 30, { c: 30 })], new Map([["b", { out_of_stock: 1 }]]));
  assert.deepEqual(r.rows.map((x) => [x.title, x.missed, x.shown, x.answers]), [["Beta", 30, 0, 30], ["Alpha", 5, 15, 20]]);
  assert.deepEqual(r.rows[0].problems, ["No FAQ", "AI showed it while it was out of stock 1 time"]);
  assert.deepEqual(r.rows[1].problems, ["Short description (12 words)", "No FAQ"]);
  assert.equal(r.ranked, true);
  assert.equal(r.unread, 1, "a product nobody could read is counted, never called broken");
  const few = rankFixes(products, prompts, [row("q2", "2026-12-01", 3, {})], new Map());
  assert.equal(few.ranked, false);
  assert.equal(few.rows[0].title, "Alpha", "with too few answers, the most problems come first");
});

test("what a source doesn't say is never a problem", () => {
  assert.deepEqual(problemsOf({ id: "a", title: "A", url: null, type: "Shoes", in_stock: true, facts: { words: 200, faqs: null, seo_description: null, pictures: null, no_alt: null, no_barcode: null } }), []);
  assert.ok(fits("running shoes", "Apparel > Running Shoes"));
  assert.ok(!fits("running shoes", "Running Socks"));
  assert.ok(!fits(null, "Shoes"));
});

test("a fix is judged only with enough answers on both sides", () => {
  const before = row("q1", "2026-11-20", 40, { a: 4 });
  assert.equal(sinceFix("a", "2026-12-01", ["q1"], [before, row("q1", "2026-12-05", 40, { a: 20 })]).verdict, "Shown more since the fix");
  assert.equal(sinceFix("a", "2026-12-01", ["q1"], [before, row("q1", "2026-12-05", 40, { a: 5 })]).verdict, "No clear change");
  const early = sinceFix("a", "2026-12-01", ["q1"], [before, row("q1", "2026-12-01", 40, { a: 40 }), row("q1", "2026-12-05", 6, { a: 6 })]);
  assert.equal(early.verdict, "Too few answers to say yet");
  assert.equal(early.share_since_pct, null);
  assert.equal(early.share_before_pct, 10);
});
