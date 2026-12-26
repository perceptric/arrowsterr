import { register } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";
register("./fixtures/loader/hooks.mjs", import.meta.url);

import { fakeDb } from "./fakeDb.ts";
import type { DraftDeps, DraftRow, DraftStore } from "../src/lib/writerDraft.ts";
import type { BriefRow, ResearchPack, WriterBrief, WriterContext } from "../src/lib/writerBrief.ts";

const { copiedLines, MAX_SAMPLES, openingOf, readPaste, samplesText, STARTERS } = await import("../src/lib/styleSamples.ts");
const { articleSample } = await import("../src/lib/pageText.ts");
const { articleSections, markdownBlocks, planText, samplesBriefPrompt } = await import("../src/lib/writerSamples.ts");
const { runDraft } = await import("../src/lib/writerDraft.ts");
const { brandText } = await import("../src/lib/writerBrief.ts");
const { cleanSettings, EMPTY_SETTINGS } = await import("../src/lib/writerSettings.ts");
const { addSamples, chatSamplesOn, samplesFor } = await import("../src/lib/styleSamplesServer.ts");
const { SYSTEM_SKILLS } = await import("../src/lib/skills/system.ts");
const { chatSkill, teachesWriting } = await import("../src/lib/skills/format.ts");

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const long = (n: number, w = "word") => Array.from({ length: n }, (_, i) => `${w}${i}`).join(" ");

test("the box tells links from writing", () => {
  assert.deepEqual(readPaste("https://a.com/x\nb.com/y, https://www.a.com/x/"), { urls: ["https://a.com/x", "https://b.com/y"], text: "" });
  assert.deepEqual(readPaste("- https://a.com/x\n2. https://b.com/y").urls, ["https://a.com/x", "https://b.com/y"]);
  const prose = "We wrote this at https://a.com/x last week.";
  assert.deepEqual(readPaste(prose), { urls: [], text: prose });
  assert.deepEqual(readPaste("  "), { urls: [], text: "" });
});

test("an article is read as its writing: headings and lists kept, buttons, menus and related posts left out", () => {
  const html = `<html><head><meta name="author" content="Dan"></head><body><nav><p>Home and all the other menu words</p></nav>
    <article><h1>Why ads fail</h1><p>Your ad isn't showing, and nobody told you why.</p><h2>Check the bid</h2><p>A low bid never enters the race.</p>
    <ul><li>Raise it a little at a time</li><li><a href="#x">Jump to bids</a></li></ul><p><a href="/x">Try Acme now</a></p>
    <h2>Related articles</h2><p>Ten more posts you will surely love to read</p><h2>One last thing</h2><p>Look again tomorrow, once Google has caught up.</p></article></body></html>`;
  const a = articleSample(html, 5000);
  assert.equal(a.title, "Why ads fail");
  assert.equal(a.author, "Dan");
  assert.equal(a.text, "Your ad isn't showing, and nobody told you why.\n\n## Check the bid\n\nA low bid never enters the race.\n\n- Raise it a little at a time\n\n## One last thing\n\nLook again tomorrow, once Google has caught up.");
  assert.equal(openingOf(a.text, 40), "Your ad isn't showing, and nobody told…");
});

test("every sample reaches the writer, sharing the room", () => {
  const list = [1, 2, 3].map((n) => ({ title: `S${n}`, author: "", text: `start${n} ${"x".repeat(9000)}` }));
  const t = samplesText(list, 6000);
  for (const n of [1, 2, 3]) assert.ok(t.includes(`start${n}`));
  assert.ok(t.length < 7500);
  assert.equal(samplesText([]), "");
});

test("a line that repeats 12 words of a sample is copying, and 11 isn't", () => {
  const s = [{ title: "A", text: long(40) }];
  assert.deepEqual(copiedLines([{ id: "0.0.0", text: `So ${long(12)}, then.` }, { id: "0.0.1", text: long(11) }], s), [{ id: "0.0.0", title: "A" }]);
});

test("the starters are links only, from the two blogs", () => {
  assert.ok(STARTERS.length >= 6 && STARTERS.length <= MAX_SAMPLES);
  for (const s of STARTERS) assert.match(s.url, /^https:\/\/(www\.saltwaterdigital|monday)\.com\//);
  for (const s of STARTERS) assert.ok(s.author && s.year <= 2022);
});

const brief = {
  titles: ["Best CRMs"], h1: "Best CRMs", metaDescription: "d", slug: "best-crms", searchIntent: "pick a CRM", reader: "founders", angle: "fit first", wordTarget: 900,
  outline: [{ h2: "What a CRM does", points: ["one line"], h3: [], sources: [1], searches: [] }, { h2: "How to pick one", points: ["test it"], h3: [], sources: [1], searches: [] }],
  entities: ["HubSpot"], gaps: [], faqs: [{ question: "Is it free?", answer: "partly" }], internalLinks: [], cta: { text: "", where: "" }, modules: [], images: [], examples: [], checks: [],
  research: { sources: [{ n: 1, url: "https://a.com/x", title: "A", domain: "a.com", kind: "serp", position: 1, words: 500 }], questions: [], engines: [], topPages: "", aiAnswers: "", searches: [] },
  model: "m", at: "",
} as unknown as WriterBrief;

test("the article's Markdown becomes the draft's sections, matched to the plan", () => {
  const md = "# Best CRMs\n\nYou have leads in four places.\n\n## What a CRM does\n\nIt keeps them **together**.\nIn one list.\n\n- Calls\n- Emails\n\n1. First\n2. Second\n\n> A quote\n\n| Tool | Price |\n| --- | --- |\n| HubSpot | $0 |\n\n### A part\n\nMore.\n\n## Picking yours\n\nTry it.\n\n## FAQs\n\n### Is it free?\n\nPartly.";
  const s = articleSections(md, brief);
  assert.deepEqual(s.map((x) => [x.key, x.h2]), [["intro", ""], ["h2-0", "What a CRM does"], ["h2-1", "How to pick one"], ["faq", "Frequently asked questions"]]);
  assert.deepEqual(s[1].blocks.map((b) => b.type), ["p", "ul", "ol", "quote", "table", "h3", "p"]);
  assert.equal(s[1].blocks[0].text, "It keeps them **together**. In one list.");
  assert.deepEqual(s[1].blocks[4].rows, [["Tool", "Price"], ["HubSpot", "$0"]]);
  // An H2 of its own keeps its words when the counts don't line up.
  assert.deepEqual(articleSections("Hi there.\n\n## New one\n\nText.\n\n## How to pick one\n\nText.\n\n## Third\n\nText.", brief).map((x) => x.key), ["intro", "h2-2", "h2-1", "h2-3"]);
  assert.equal(markdownBlocks("Text right before a list:\n- one\n- two").length, 2);
});

const sample = { id: "s", url: "", title: "Loved article", author: "", text: `Here is how we like to write. ${long(60, "lifted")}`, words: 70 };
const ctx = {
  brand: { name: "Nova", domain: "nova.com" }, voice: { tone: ["bold"], sentences: "short", use: ["zing"], avoid: ["meh"], naming: "Nova, never NOVA", reader: "founders" }, kit: null, guidelines: null, sample: "OLD SAMPLE TEXT ".repeat(30), sitemap: [], stage: "bofu",
  settings: { ...EMPTY_SETTINGS, samples: true, custom: [{ id: "r1", label: "Prices", prompt: "Write prices in euros.", on: true }] }, samples: [sample],
} as unknown as WriterContext;
const pack = { keyword: "best crm", pages: [{ url: "https://a.com/x", title: "A", domain: "a.com", kind: "serp", position: 1, words: 500, headings: [], body: "HubSpot has a free plan for 2 people." }], questions: [], aiOverview: null, answers: [] } as unknown as ResearchPack;

test("a brand on samples is told its facts, its own rules and the samples, and none of the house rules", () => {
  const t = brandText(ctx);
  for (const has of ["Loved article", "Write prices in euros.", "Nova, never NOVA", "the way they're written"]) assert.ok(t.includes(has), has);
  for (const no of ["OLD SAMPLE", "zing", "House rules", "house rule", "Tone: bold"]) assert.ok(!t.includes(no), no);
  const plan = samplesBriefPrompt({ keyword: "best crm", notes: "", note: null }, ctx, "n1: a fact", [], pack.pages);
  assert.ok(plan.includes("best crm") && !/em dash|house/i.test(plan));
  assert.ok(planText(brief, "").includes("How to pick one"));
});

function setup(seed: Partial<DraftRow> = {}) {
  const row = { id: "d1", workspace_id: "w", brand_id: "b", site_id: "s", item_id: "i", brief_id: "br", doc_id: null, status: "generating", step: "sections", version: 1, note: null, sections: [], checked: null, check_at: null, modules: [], styled: null, images: null, period: "", words: 0, error: null, ready_at: null, ...seed } as DraftRow;
  const docs: unknown[] = [];
  const store: DraftStore = {
    draft: async () => structuredClone(row),
    brief: async () => ({ id: "br", keyword: "best crm", notes: "", note: null, brief }) as unknown as BriefRow,
    update: async (_id, patch) => void Object.assign(row, structuredClone(patch)),
    saveDoc: async (_d, doc) => (docs.push(doc.content), "doc1"),
  };
  return { row, docs, store };
}
const never = (what: string) => async () => assert.fail(`${what} ran`);
const article = `You have leads in four places.\n\n## What a CRM does\n\nIt keeps them together. ${cap(long(14, "lifted"))}.\n\n## How to pick one\n\nHubSpot is free for 2 people. It costs $900 after that.`;
const deps = (over: Partial<DraftDeps> = {}): DraftDeps => ({
  context: async () => ({ ctx, pack }),
  writeSection: never("a section"), flow: never("the flow pass"), styleReview: never("the style review"), styleFix: never("a style fix"), polish: never("the polish"), gain: never("the gain check"),
  writeArticle: async () => article,
  reword: async (_p, prompt) => ({ lines: [{ id: /^(1\.0\.\d): Lifted0/m.exec(prompt)![1], text: "Every lead sits in one list." }] }),
  check: async (_p, prompt) => ({ cut: [{ id: /^(2\.0\.\d): It costs/m.exec(prompt)![1], why: "no source", fix: "" }] }),
  buildModule: never("a module"), model: "m", ...over,
});

test("the whole article is written in one call; copied lines get new words, unsupported ones go, and no style pass runs", async () => {
  const { row, docs, store } = setup();
  assert.deepEqual(await runDraft(store, deps(), "d1", 1), { state: "done" });
  const doc = JSON.stringify(docs[0]);
  assert.ok(doc.includes("Every lead sits in one list.") && !/lifted0/i.test(doc));
  assert.ok(doc.includes("HubSpot is free for 2 people.") && !doc.includes("$900"));
  assert.equal(row.styled?.copied?.[0].why, 'Repeats "Loved article"');
  assert.equal(row.styled?.proof?.verdict, "Ship");
  assert.equal(row.styled?.proof?.lint, 0);
});

test("with no new words, or words that still copy, the line is cut", async () => {
  for (const reword of [async () => ({ lines: [] }), async (_p: string, prompt: string) => ({ lines: [{ id: /^(1\.0\.\d): Lifted0/m.exec(prompt)![1], text: `Well, ${long(13, "lifted")}.` }] })]) {
    const { docs, store } = setup();
    await runDraft(store, deps({ reword }), "d1", 1);
    const doc = JSON.stringify(docs[0]);
    assert.ok(!/lifted0/i.test(doc) && doc.includes("It keeps them together."));
  }
});

test("a draft goes on the way it started, and a saved article is never paid for twice", async () => {
  const { row, store } = setup();
  await assert.rejects(runDraft(store, deps({ check: async () => Promise.reject(new Error("killed")) }), "d1", 1), /killed/);
  assert.equal(row.styled?.done, true);
  // Turned off midway: still no style pass, and the article isn't written again.
  const off = { ...ctx, samples: undefined, settings: EMPTY_SETTINGS } as WriterContext;
  assert.deepEqual(await runDraft(store, deps({ context: async () => ({ ctx: off, pack }), writeArticle: never("the article") as never }), "d1", 1), { state: "done" });
});

test("samples are saved with room for ten, never twice, and the setting is off until it's turned on", async () => {
  const db = fakeDb({ style_samples: [{ id: "1", brand_id: "b", url: "https://a.com/x", title: "A", author: "", text: "t", words: 1, created_at: "1" }], brands: [{ id: "b", workspace_id: "w", name: "Nova" }, { id: "c", workspace_id: "w", name: "Other" }], writer_settings: [{ brand_id: "b", workspace_id: "w", settings: { samples: true } }] }) as never;
  const brand = { id: "b", workspace_id: "w" };
  assert.match((await addSamples(db, brand, { urls: ["https://www.a.com/x/"], text: "" }))[0].error!, /already here/);
  assert.match((await addSamples(db, brand, { urls: [], text: "too short" }))[0].error!, /at least 150 words/);
  const [ok] = await addSamples(db, brand, { urls: [], text: `Our best post\n\n${long(200)}` });
  assert.equal(ok.sample?.title, "Our best post");
  assert.deepEqual((await samplesFor(db, "b")).map((s) => s.title), ["A", "Our best post"]);
  for (let i = 0; i < 8; i++) await addSamples(db, brand, { urls: [], text: `Post ${i}\n\n${long(200)}` });
  assert.match((await addSamples(db, brand, { urls: [], text: long(200) }))[0].error!, /can have 10/);
  assert.equal(await chatSamplesOn(db, "w", "nova"), true);
  assert.equal(await chatSamplesOn(db, "w", "Other"), false);
  assert.equal(await chatSamplesOn(db, "w", null), true);
  assert.equal(cleanSettings({}).samples, false);
  assert.equal(cleanSettings({ samples: true }).samples, true);
});

test("Zippie drops the 61 writing skills and keeps the rest", () => {
  const gone = SYSTEM_SKILLS.filter(teachesWriting);
  assert.equal(gone.length, 61);
  assert.ok(!gone.some((s) => !chatSkill(s) && s.slug === "visual-planning"));
  assert.ok(SYSTEM_SKILLS.some((s) => s.group === "page" && !teachesWriting(s)));
});
