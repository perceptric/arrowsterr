import assert from "node:assert/strict";
import test from "node:test";
import { defaultVoice, fallbackGuidelines, guidelinesBody } from "../src/lib/brandSetup.ts";
import { cleanBrief, readExamples, webUrl, withExampleShots, type BriefRow, type ResearchPack, type WriterBrief, type WriterContext } from "../src/lib/writerBrief.ts";
import { buildDoc, runDraft, sourcesFor, type DraftDeps, type DraftRow, type DraftStore } from "../src/lib/writerDraft.ts";
import { proofDraft } from "../src/lib/writerProof.ts";
import type { ImagesOut } from "../src/lib/writerImageTypes.ts";

const p = (text: string) => ({ type: "p" as const, text, items: [], rows: [] });

// ─────────────── brand setup ───────────────
test("a brand without a voice gets the default voice with its own name, and guidelines from its homepage", () => {
  const v = defaultVoice({ name: "Acme" }, "Founders of small SaaS teams");
  assert.match(v.naming, /"Acme"/);
  assert.equal(v.reader, "Founders of small SaaS teams");
  assert.ok(v.tone.includes("friendly"));
  assert.equal(defaultVoice({ name: "Acme" }).reader.length > 0, true, "a reader even without guidelines");
  const g = guidelinesBody({ name: "Acme", domain: "acme.com" }, { about: "Acme is a CRM software company that helps small teams sell.", offer: ["Acme CRM: pipelines"], reader: "Sales leads", proof: [], words: ["Acme CRM"], cta: "Start free" });
  assert.match(g.body, /^# Acme/);
  assert.match(g.body, /## What we offer\n- Acme CRM: pipelines/);
  assert.ok(!/Proof we can use/.test(g.body), "no empty sections");
  assert.equal(g.reader, "Sales leads");
  assert.match(fallbackGuidelines({ name: "Acme", domain: "acme.com" }), /https:\/\/acme.com/);
});

// ─────────────── the brief's examples and images ───────────────
const research = { sources: [{ n: 1, url: "https://a.com/x", title: "A", domain: "a.com", kind: "serp" as const, position: 1, words: 900 }], questions: [], engines: [] };

test("the brief keeps real examples, gives each a screenshot and drops charts without sources", () => {
  const raw = {
    titles: ["2 Best CRMs"],
    h1: "2 Best CRMs",
    outline: [
      { h2: "1. HubSpot", points: ["Free plan"], h3: [], sources: [1] },
      { h2: "2. Attio", points: ["Startups"], h3: [], sources: [1] },
    ],
    examples: [
      { name: "HubSpot", url: "hubspot.com", kind: "CRM software", opener: "HubSpot is a CRM software company that ...", facts: ["Free plan"], sources: [1, 7] },
      { name: "Attio", url: "javascript:alert(1)", kind: "CRM", opener: "", facts: [], sources: [] },
    ],
    images: [
      { placement: "1. HubSpot", kind: "chart", shows: "Prices", alt: "", url: "", numbers: "Free; $20", sources: [] },
      { placement: "2. Attio", kind: "steps", shows: "Setup in steps", alt: "Setup", url: "", numbers: "", sources: [] },
      { placement: "2. Attio", kind: "screenshot", shows: "Attio's homepage", alt: "Attio", url: "", numbers: "", sources: [] },
    ],
    checks: ["Attio's seat price"],
  };
  const b = cleanBrief(raw, research, [], { model: "m", at: "", keyword: "best crm" });
  assert.deepEqual(b.examples?.map((e) => [e.name, e.url, e.sources]), [["HubSpot", "https://hubspot.com/", [1]]], "a bad address is dropped, unknown sources too");
  assert.deepEqual(
    b.images?.map((m) => [m.placement, m.kind]),
    [
      ["1. HubSpot", "screenshot"],
      ["2. Attio", "steps"],
    ],
    "a chart with no source and a screenshot with no page are dropped; HubSpot gets its screenshot",
  );
  assert.deepEqual(b.checks, ["Attio's seat price"]);
  assert.equal(webUrl("http://10.0.0.1/x"), "", "no IP addresses");
  assert.equal(webUrl("https://user:pw@site.com"), "");
  assert.equal(withExampleShots([], [{ name: "Zapier", url: "https://zapier.com/" }], ["Intro", "3. Zapier"])[0].placement, "3. Zapier");
});

test("examples' own pages are read and added to the sources, and a page that fails is kept with its error", async () => {
  const b = { examples: [{ name: "HubSpot", url: "https://hubspot.com/", kind: "CRM", opener: "", facts: [], sources: [1] }, { name: "Down", url: "https://down.com/", kind: "", opener: "", facts: [], sources: [] }], research: { ...research, topPages: "", aiAnswers: "" } } as unknown as WriterBrief;
  const out = await readExamples(b, async (url) => (url.includes("down") || url.endsWith("/pricing") ? Promise.reject(new Error("timeout")) : { title: "HubSpot", text: "HubSpot is a CRM platform with free tools.", ok: true }));
  assert.equal(out.research.sources.length, 2);
  assert.deepEqual(out.research.sources[1], { n: 2, url: "https://hubspot.com/", title: "HubSpot", domain: "hubspot.com", kind: "example", position: null, words: 8 });
  assert.deepEqual(out.examples?.[0].sources, [1, 2]);
  assert.equal(out.examples?.[1].page?.ok, false);
  assert.equal(out.examples?.[1].page?.error, "timeout");
  // The draft reads the example's page as a numbered source.
  const pages = sourcesFor({ ...b, ...out } as WriterBrief, { keyword: "", pages: [], questions: [], aiOverview: "", answers: [] });
  assert.equal(pages[1].body, "HubSpot is a CRM platform with free tools.");
});

test("an example's pricing page is read with its own page, so plans and prices come from the source", async () => {
  const b = { examples: [{ name: "HubSpot", url: "https://hubspot.com/products/crm", kind: "CRM", opener: "", facts: [], sources: [] }], research: { ...research, topPages: "", aiAnswers: "" } } as unknown as WriterBrief;
  const asked: string[] = [];
  const out = await readExamples(b, async (url) => (asked.push(url), url.endsWith("/pricing") ? { title: "Pricing", text: "Starter $20 per seat per month.", ok: true } : { title: "HubSpot", text: "HubSpot is a CRM.", ok: true }));
  assert.deepEqual(asked.sort(), ["https://hubspot.com/pricing", "https://hubspot.com/products/crm"]);
  assert.match(out.examples![0].page!.text, /HubSpot is a CRM\.\n\nPricing page \(https:\/\/hubspot\.com\/pricing\):\nStarter \$20/);
});

// ─────────────── the draft ───────────────
const ctx: WriterContext = { brand: { name: "Acme", domain: "acme.com" }, voice: null, kit: null, guidelines: null, sitemap: [] };
const pack: ResearchPack = { keyword: "crm", pages: [{ url: "https://a.com/x", title: "A", domain: "a.com", kind: "serp", position: 1, words: 900, headings: [], body: "HubSpot has a free plan." }], questions: [], aiOverview: "", answers: [] };
const brief: WriterBrief = {
  titles: ["5 Best CRMs"],
  h1: "5 Best CRMs",
  metaDescription: "",
  slug: "best-crms",
  searchIntent: "",
  reader: "",
  angle: "",
  wordTarget: 900,
  outline: [{ h2: "1. HubSpot", points: ["Free plan"], h3: [], sources: [1] }],
  entities: [],
  gaps: [],
  faqs: [],
  internalLinks: [],
  cta: { text: "", where: "" },
  modules: [],
  images: [{ placement: "1. HubSpot", kind: "screenshot", shows: "HubSpot", alt: "HubSpot's homepage", url: "https://hubspot.com/" }],
  examples: [{ name: "HubSpot", url: "https://hubspot.com/", kind: "CRM", opener: "HubSpot is a CRM software company that helps teams sell.", facts: [], sources: [1] }],
  research: { ...research, topPages: "", aiAnswers: "" },
  model: "m",
  at: "",
};
const briefRow: BriefRow = { id: "b1", workspace_id: "w1", brand_id: "br1", site_id: "s1", item_id: "i1", keyword: "crm", research_run_id: "r1", status: "approved", step: "done", brief, notes: "", note: null, version: 1, error: null };
const draftRow = (): DraftRow => ({ id: "d1", workspace_id: "w1", brand_id: "br1", site_id: "s1", item_id: "i1", brief_id: "b1", doc_id: null, status: "generating", step: "sections", version: 1, note: null, sections: [], checked: null, check_at: null, modules: [], period: "2026-10", words: 0, error: null, ready_at: null });

function memory() {
  const db = { row: draftRow(), docs: [] as { id: string; content: Record<string, unknown>; meta: Record<string, unknown> }[] };
  const store: DraftStore = {
    draft: async () => structuredClone(db.row),
    brief: async () => structuredClone(briefRow),
    update: async (_id, patch) => void Object.assign(db.row, structuredClone(patch)),
    saveDoc: async (_d, doc) => {
      db.docs.push({ id: "doc1", content: doc.content, meta: doc.meta });
      return "doc1";
    },
  };
  return { db, store };
}

const TEXT = "If you need a CRM, this list helps you pick one.\n\n## 1. HubSpot\n\nHubSpot is a CRM for sales teams.\n\nIt has a free plan for small teams [per A](https://a.com/x).";

function deps(calls: Record<string, number>, images?: () => ImagesOut): DraftDeps {
  const n = (k: string) => (calls[k] = (calls[k] ?? 0) + 1);
  return {
    context: async () => ({ ctx, pack }),
    writeArticle: async () => (n("article"), TEXT),
    check: async () => (n("check"), { cut: [] }),
    images: async () => {
      n("images");
      return images ? images() : { state: "done", placed: [{ placement: "1. HubSpot", kind: "screenshot", src: "https://cdn/x.jpg", alt: "HubSpot's homepage", width: 1600, height: 1000, caption: "HubSpot's homepage today" }], missing: [], featured: { placement: "featured", kind: "featured", src: "https://cdn/f.png", alt: "", width: 1200, height: 630 } } as ImagesOut;
    },
    buildModule: async () => ({ html: "" }),
    model: "m",
  };
}

test("the draft writes the article, checks it, places its images with their size and caption, and counts its title", async () => {
  const calls: Record<string, number> = {};
  const { db, store } = memory();
  assert.deepEqual(await runDraft(store, deps(calls), "d1", 1), { state: "done" });
  assert.deepEqual(calls, { article: 1, check: 1, images: 1 });
  const content = (db.docs[0].content as { content: { type: string; attrs?: Record<string, unknown> }[] }).content;
  const at = content.findIndex((x) => x.type === "image");
  assert.equal(content[at - 1].type, "paragraph", "the screenshot sits after a paragraph of its section");
  assert.deepEqual(content[at].attrs, { src: "https://cdn/x.jpg", alt: "HubSpot's homepage", title: "HubSpot's homepage today", caption: "HubSpot's homepage today", width: 1600, height: 1000 });
  assert.equal(db.docs[0].meta.image, "https://cdn/f.png", "the featured image goes to Publish");
  assert.equal(db.docs[0].meta.title, "1 Best CRMs", "the title counts what the article has");
  assert.ok(!content.some((x) => x.type === "note"), "no image notes when the images were made");
});

test("while the worker makes images the draft waits without paying, and missing images become notes", async () => {
  const calls: Record<string, number> = {};
  const { db, store } = memory();
  let ready = false;
  const images = (): ImagesOut => (ready ? { state: "done", placed: [], missing: [{ placement: "1. HubSpot", kind: "screenshot", shows: "HubSpot", url: "https://hubspot.com/", reason: "The page blocked the screenshot." }], featured: null } : { state: "wait", why: "images" });
  const first = await runDraft(store, deps(calls, images), "d1", 1);
  assert.equal(first.state, "wait");
  const paid = calls.article + calls.check;
  await runDraft(store, deps(calls, images), "d1", 1);
  assert.equal(calls.article + calls.check, paid, "waiting pays nothing");
  ready = true;
  assert.deepEqual(await runDraft(store, deps(calls, images), "d1", 1), { state: "done" });
  const notes = (db.docs[0].content as { content: { type: string; content?: { text: string }[] }[] }).content.filter((x) => x.type === "note");
  assert.equal(notes.length, 1);
  assert.match(notes[0].content![0].text, /^Add screenshot: HubSpot \(https:\/\/hubspot.com\/\)\. The page blocked/);
});

test("older briefs without image kinds keep their image notes", () => {
  const old = { ...brief, images: [{ placement: "1. HubSpot", shows: "A chart", alt: "" }] };
  const doc = buildDoc(old, [{ key: "h2-0", h2: "1. HubSpot", blocks: [p("Text here.")] }], [], { placed: [], missing: [], featured: null });
  assert.deepEqual(
    (doc.content.content as { type: string }[]).map((x) => x.type),
    ["heading", "paragraph", "note"],
  );
});

test("the proof holds a draft with a marker, a paragraph printed twice, a wrong count or a wrong weekday", async () => {
  const list = (items: string[]) => ({ type: "ul" as const, text: "", items, rows: [] });
  const para = (text: string) => ({ type: "p" as const, text, items: [], rows: [] });
  const ok = proofDraft([{ key: "a", h2: "Steps", blocks: [para("Follow these 3 steps to plan the month:"), list(["Pick topics.", "Write briefs.", "Publish."])] }]);
  assert.equal(ok.verdict, "Ship");
  const bad = proofDraft([
    { key: "a", h2: "Steps", blocks: [para("Follow these 4 steps to plan the month:"), list(["Pick topics.", "Write briefs.", "Publish."])] },
    { key: "b", h2: "Dates", blocks: [para("The sale starts on Monday, November 13, 2026 for every store in the country."), para("Add [DETAIL NEEDED: the client's result] here.")] },
    { key: "c", h2: "Again", blocks: [para("The sale starts on Monday, November 13, 2026 for every store in the country."), para("Check the the price first.")] },
  ]);
  assert.equal(bad.verdict, "Hold");
  const r = bad.reasons.join(" | ");
  assert.match(r, /says 4 steps and lists 3/);
  assert.match(r, /is a Friday/);
  assert.match(r, /DETAIL NEEDED/);
  assert.match(r, /appears twice/);
  assert.match(r, /"the the"/);
});

test("the proof leaves names and far-off counts alone (false holds from the Phase 2 run)", async () => {
  const list = (items: string[]) => ({ type: "ul" as const, text: "", items, rows: [] });
  const para = (text: string) => ({ type: "p" as const, text, items: [], rows: [] });
  const out = proofDraft([
    { key: "a", h2: "What is Scrum?", blocks: [para('It traces back to the 1986 paper "New New Product Development Game" by Takeuchi and Nonaka.')] },
    { key: "b", h2: "", blocks: [para("It gives you a ranked shortlist of seven tools, each judged by the same four checks, and you can use it in these ways:"), list(["Compare prices.", "Read pros and cons.", "Pick two or three."])] },
  ]);
  assert.equal(out.verdict, "Ship", out.reasons.join(" | "));
  const real = proofDraft([{ key: "c", h2: "Trail", blocks: [para("If you mix trail with road, you have two options to look at:"), list(["The Nike ACG Pegasus Trail."])] }]);
  assert.match(real.reasons.join(" "), /says two options and lists 1/);
});

