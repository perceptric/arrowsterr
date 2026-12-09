import { test } from "node:test";
import assert from "node:assert/strict";
import { applyFlow, cleanGain, cutLines, reviseAsks, reviseAudit } from "../src/lib/writerFlow.ts";
import { applyCheck, buildDoc, DRAFT_SO_FAR, faqFacts, faqSchema, planSections, sectionPrompt, type Section } from "../src/lib/writerDraft.ts";
import { aiText, brandText, promptsFor, type WriterBrief, type WriterContext } from "../src/lib/writerBrief.ts";
import { holdReasons } from "../src/lib/writerPolish.ts";
import { factAudit } from "../src/lib/factAudit.ts";

const p = (text: string) => ({ type: "p" as const, text, items: [], rows: [] });
const h3 = (text: string) => ({ type: "h3" as const, text, items: [], rows: [] });
const ul = (items: string[]) => ({ type: "ul" as const, text: "", items, rows: [] });
const has = (text: string, part: string, why?: string) => assert.ok(text.includes(part), why ?? `expected "${part}"`);
const lacks = (text: string, part: string, why?: string) => assert.ok(!text.includes(part), why ?? `unexpected "${part}"`);
const TARGET = 1500; // a brief's word target
const PAIRS = 2; // questions in the FAQ fixture
const GAIN_TOO_HIGH = 14;
const GAIN_TOP = 10;
const SHORT_DRAFT = 300;
const LOW_GAIN = 3;
const CITED_TIMES = 4;

// ─────────────── the fact check repairs ───────────────
test("the check repairs a line from the sources, and cuts what no source backs", () => {
  const s: Section[] = [{ key: "h2-0", h2: "Prices", blocks: [p("HubSpot is free. Pipedrive costs $99 a month. Attio costs $500 a seat. Pick one.")] }];
  const out = applyCheck(
    s,
    [
      { id: "0.0.1", why: "The page says $14.", fix: "Pipedrive starts at [$14 a month](https://a.com/crm)." },
      { id: "0.0.2", why: "No page gives Attio's price.", fix: "Attio costs $450 a seat." },
    ],
    { urls: ["https://a.com/crm"], domain: "acme.com" },
    { corpus: "Pipedrive starts at $14 a month." },
  );
  assert.equal(out.sections[0].blocks[0].text, "HubSpot is free. Pipedrive starts at [$14 a month](https://a.com/crm). Pick one.");
  assert.deepEqual(out.fixed?.map((f) => f.id), ["0.0.1"]);
  assert.deepEqual(out.cut.map((c) => c.id), ["0.0.2"], "the repair added a number no source holds, so the line is cut");
});

test("a repair the house lint finds more in is cut, and an empty fix cuts", () => {
  const s: Section[] = [{ key: "h2-0", h2: "Plans", blocks: [ul(["HubSpot has a free plan for small teams.", "Pipedrive is the cheapest pick."])] }];
  const out = applyCheck(
    s,
    [
      { id: "0.0.i0", why: "x", fix: "HubSpot has a robust, seamless free plan — game-changing for teams!" },
      { id: "0.0.i1", why: "y", fix: "" },
    ],
    { urls: [], domain: "acme.com" },
    { corpus: "" },
  );
  assert.equal(out.sections.length, 0, "both lines go, and the section with them");
  assert.equal(out.fixed?.length, 0);
});

// ─────────────── the FAQ ───────────────
test("the FAQ gets the notes that share words with each question", () => {
  const b = {
    faqs: [{ question: "How much does Pipedrive cost per month?", answer: "Plans start low." }],
    notes: [
      { id: "n1", source: 1, quote: "Pipedrive starts at $14 per month.", fact: "Pipedrive costs $14 per month to start.", numbers: ["14"] },
      { id: "n2", source: 2, quote: "Attio is built for startups.", fact: "Attio targets startups.", numbers: [] },
    ],
  } as Pick<WriterBrief, "faqs" | "notes">;
  assert.deepEqual(faqFacts(b), ["n1"]);
});

test("the FAQ becomes FAQPage structured data in the doc's meta", () => {
  const sections: Section[] = [
    { key: "intro", h2: "", blocks: [p("Intro.")] },
    { key: "faq", h2: "Frequently asked questions", blocks: [h3("What is the cheapest CRM?"), p("HubSpot has a [free plan](https://a.com/crm)."), h3("Is Attio for startups?"), p("Yes, it is **built** for them."), ul(["It grows with you."])] },
  ];
  const json = JSON.parse(faqSchema(sections));
  assert.equal(json["@type"], "FAQPage");
  assert.equal(json.mainEntity.length, PAIRS);
  assert.equal(json.mainEntity[0].acceptedAnswer.text, "HubSpot has a free plan.");
  assert.equal(json.mainEntity[1].acceptedAnswer.text, "Yes, it is built for them. It grows with you.");
  const brief = { titles: ["T"], h1: "T", metaDescription: "", slug: "t", images: [] } as unknown as WriterBrief;
  assert.equal(buildDoc(brief, sections, []).meta.schema, faqSchema(sections));
  assert.equal(buildDoc(brief, sections.slice(0, 1), []).meta.schema, undefined);
  assert.equal(faqSchema(sections.slice(0, 1)), "");
});

// ─────────────── the draft so far ───────────────
test("each section reads the whole draft so far, from the end when it's long", () => {
  const brief = { h1: "T", wordTarget: TARGET, outline: [{ h2: "A", points: ["x"], h3: [], sources: [] }, { h2: "B", points: ["y"], h3: [], sources: [] }], faqs: [], internalLinks: [], cta: { text: "", where: "" }, angle: "", searchIntent: "", examples: [] } as unknown as WriterBrief;
  const plan = planSections(brief);
  const intro: Section = { key: "intro", h2: "", blocks: [p("The intro opens on the reader's task.")] };
  const a: Section = { key: "h2-0", h2: "A", blocks: [p("Section A makes its point.")] };
  const last = plan.length - 1;
  const prompt = sectionPrompt(plan, last, brief, [], [intro, a], null);
  has(prompt, "The draft so far");
  has(prompt, "The intro opens on the reader's task", "the intro, not only the section before");
  const long: Section = { key: "h2-0", h2: "A", blocks: [p(`${"word ".repeat(DRAFT_SO_FAR)}END.`)] };
  const clipped = sectionPrompt(plan, last, brief, [], [intro, long], null);
  has(clipped, "END.");
  lacks(clipped, "reader's task", "a long draft is read from the end");
});

// ─────────────── the flow pass ───────────────
test("the flow pass applies its edits and cuts, and never cuts a linked line or a block an edit changed", () => {
  const s: Section[] = [
    { key: "intro", h2: "", blocks: [p("Most teams pick a CRM too early. They regret it later on in the year.")] },
    { key: "h2-0", h2: "Price", blocks: [p("Most teams pick a CRM too early. Price matters most for small teams. See [the guide](https://a.com/crm) for plans.")] },
  ];
  const out = applyFlow(s, {
    edits: [{ id: "0.0.1", text: "Many of them regret it by the end of the year.", why: "plainer" }],
    cut: [
      { id: "1.0.0", why: "repeats the intro" },
      { id: "1.0.2", why: "linked line" },
      { id: "0.0.0", why: "in an edited block" },
      { id: "9.9.9", why: "unknown" },
    ],
  });
  assert.equal(out.sections[1].blocks[0].text, "Price matters most for small teams. See [the guide](https://a.com/crm) for plans.");
  assert.equal(out.sections[0].blocks[0].text, "Most teams pick a CRM too early. Many of them regret it by the end of the year.");
  assert.deepEqual(out.cut.map((c) => c.id), ["1.0.0"]);
});

test("a cut that would empty its block is skipped", () => {
  const s: Section[] = [{ key: "h2-0", h2: "A", blocks: [p("Only line."), ul(["One.", "Two."])] }];
  const out = cutLines(s, new Set(["0.0.0", "0.1.i0"]));
  assert.equal(out.sections[0].blocks[0].text, "Only line.");
  assert.deepEqual(out.sections[0].blocks[1].items, ["Two."]);
  assert.deepEqual(out.cut, ["0.1.i0"]);
});

// ─────────────── gain and revise ───────────────
test("the gain reply is clamped to 0 to 10 and keeps only known sections", () => {
  const g = cleanGain({ gain: GAIN_TOO_HIGH, new: ["A cost table"], thin: [{ key: "[h2-0]", add: "Add note n3's price." }, { key: "h2-9", add: "x" }] }, ["intro", "h2-0"]);
  assert.equal(g.gain, GAIN_TOP);
  assert.deepEqual(g.thin, [{ key: "h2-0", add: "Add note n3's price." }]);
  assert.equal(cleanGain(null, []).gain, 0);
});

test("the revise asks go to the sections the gain, the names and the length point to", () => {
  const s: Section[] = [
    { key: "intro", h2: "", blocks: [p("Intro about tools.")] },
    { key: "h2-0", h2: "Pricing", blocks: [p("Pricing for every plan and seat, in detail, with more words here.")] },
    { key: "h2-1", h2: "Setup", blocks: [p("Setup steps for the pipeline.")] },
    { key: "faq", h2: "FAQ", blocks: [p("Pipeline answers.")] },
  ];
  const words = (x: Section) => x.blocks.map((b) => b.text).join(" ").split(" ").length;
  const asks = reviseAsks(s, { fixes: [], entities: { missing: ["sales pipeline"] }, words: SHORT_DRAFT, target: TARGET }, { gain: LOW_GAIN, new: [], thin: [{ key: "h2-0", add: "Add note n2." }] }, words);
  const pricing = s.findIndex((x) => x.key === "h2-0");
  const setup = s.findIndex((x) => x.key === "h2-1");
  has(asks.get(pricing)!.join(" "), "Add note n2");
  has(asks.get(setup)!.join(" "), "sales pipeline", "the name goes to the section closest to it, never the FAQ");
  has(asks.get(setup)!.join(" "), "Go deeper", "the thinnest section goes deeper");
});

test("a revise may add a value a source holds, and nothing else", () => {
  const before: Section = { key: "h2-0", h2: "A", blocks: [p("Pipedrive is cheap for [small teams](https://a.com/crm).")] };
  const sourced: Section = { key: "h2-0", h2: "A", blocks: [p("Pipedrive is cheap for [small teams](https://a.com/crm). It starts at $14 a month.")] };
  const made: Section = { key: "h2-0", h2: "A", blocks: [p("Pipedrive is cheap for [small teams](https://a.com/crm). It starts at $9 a month.")] };
  const lost: Section = { key: "h2-0", h2: "A", blocks: [p("Pipedrive is cheap for small teams.")] };
  const opts = { names: ["Pipedrive"], corpus: "Pipedrive starts at $14 a month.", urls: ["https://a.com/crm"] };
  assert.notEqual(reviseAudit(before, sourced, opts).status, "BLOCK");
  assert.equal(reviseAudit(before, made, opts).status, "BLOCK");
  assert.equal(reviseAudit(before, lost, opts).status, "BLOCK", "a link is gone");
  assert.equal(factAudit("a 5", "a 5 and 14").status, "BLOCK", "without mayAdd, every added value blocks");
});

// ─────────────── brand facts and AI answers ───────────────
test("the writer reads the brand's facts and what AI answers say today", () => {
  const ctx: WriterContext = {
    brand: { name: "Acme", domain: "acme.com" },
    voice: null,
    kit: null,
    guidelines: null,
    sitemap: [],
    profile: "Products: Acme CRM, from $12 a seat.",
    ai: { answers: [{ engine: "chatgpt", prompt: "crm for startups", text: "HubSpot is a common pick.", named: false }], cited: [{ url: "https://a.com/crm", n: CITED_TIMES }] },
  };
  const text = brandText(ctx);
  has(text, "Brand facts");
  has(text, "Acme CRM, from $12 a seat");
  has(text, "doesn't name Acme");
  has(text, `https://a.com/crm (${CITED_TIMES})`);
  has(text, "never cite them");
  assert.equal(aiText("Acme", null), "");
});

test("the tracked prompts closest to the keyword are picked", () => {
  const prompts = ["best email tool", "crm for small startups", "what is a crm", "project boards"];
  assert.deepEqual(promptsFor(prompts, "best crm for startups"), ["crm for small startups", "what is a crm"]);
  assert.deepEqual(promptsFor(prompts, "garden hoses"), []);
});

// ─────────────── autopilot ───────────────
test("a draft the proof held never goes out on autopilot", () => {
  assert.deepEqual(holdReasons({ proof: { verdict: "Hold", reasons: ['"the the" in the intro'] } }), ['"the the" in the intro']);
  assert.equal(holdReasons({ proof: { verdict: "Ship", reasons: [] } }), null);
  assert.equal(holdReasons(null), null);
});
