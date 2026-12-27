import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCheck, buildDoc, faqSchema, type Section } from "../src/lib/writerDraft.ts";
import { aiText, brandText, promptsFor, type WriterBrief, type WriterContext } from "../src/lib/writerBrief.ts";
import { holdReasons } from "../src/lib/writerProof.ts";
import { backedBy, values } from "../src/lib/factAudit.ts";
import { splitSentences } from "../src/lib/sentences.ts";

const p = (text: string) => ({ type: "p" as const, text, items: [], rows: [] });
const h3 = (text: string) => ({ type: "h3" as const, text, items: [], rows: [] });
const ul = (items: string[]) => ({ type: "ul" as const, text: "", items, rows: [] });
const has = (text: string, part: string, why?: string) => assert.ok(text.includes(part), why ?? `expected "${part}"`);
const PAIRS = 2; // questions in the FAQ fixture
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
    "Pipedrive starts at $14 a month.",
  );
  assert.equal(out.sections[0].blocks[0].text, "HubSpot is free. Pipedrive starts at [$14 a month](https://a.com/crm). Pick one.");
  assert.deepEqual(out.fixed?.map((f) => f.id), ["0.0.1"]);
  assert.deepEqual(out.cut.map((c) => c.id), ["0.0.2"], "the repair added a number no source holds, so the line is cut");
});

test("a repair with nothing in it cuts the line, and an empty list or table takes the line leading into it", () => {
  const s: Section[] = [{ key: "h2-0", h2: "Plans", blocks: [p("Prices moved this year. These are the plans:"), ul(["HubSpot is $900.", "Attio is $800."]), p("Pick one.")] }];
  const out = applyCheck(s, [{ id: "0.1.i0", why: "x", fix: "" }, { id: "0.1.i1", why: "y", fix: "Attio is $700." }], { urls: [], domain: "acme.com" });
  assert.deepEqual(out.sections[0].blocks.map((b) => b.text), ["Prices moved this year.", "Pick one."]);
  assert.equal(out.fixed?.length, 0, "$700 is in no source");
});

test("values are read the same however they're written, and quoted words have to be in the sources", () => {
  assert.deepEqual(values("It costs $1,200, or 15%, on Jan 5, 2026."), ["date 2026-01-05", "number 1200", "number 15"]);
  const ok = backedBy('The CEO said "we answer every single review" in 2024.');
  assert.ok(ok('They say "we answer every single review" now.'));
  assert.ok(!ok('They say "we ignore every single review" now.'));
});

test("the sentence splitter keeps initials, abbreviations and closing quotes inside their sentence", () => {
  assert.deepEqual(splitSentences("A.O. Smith makes water heaters. They last 10 years."), ["A.O. Smith makes water heaters.", "They last 10 years."]);
  assert.deepEqual(splitSentences("Prices rose in the U.S. Prices fell in Canada."), ["Prices rose in the U.S. Prices fell in Canada."]);
  assert.deepEqual(splitSentences("Pick a tool, e.g. Asana. Then plan."), ["Pick a tool, e.g. Asana.", "Then plan."]);
  assert.deepEqual(splitSentences('She said "go." Then we went! Did it work? Yes.'), ['She said "go."', "Then we went!", "Did it work?", "Yes."]);
  assert.deepEqual(splitSentences("[A.O. Smith](https://x.com) splits the cost. It helps."), ["[A.O. Smith](https://x.com) splits the cost.", "It helps."]);
  assert.deepEqual(splitSentences("See [Is it safe? Yes. Here's why](https://x.com/a.b) now. Next."), ["See [Is it safe? Yes. Here's why](https://x.com/a.b) now.", "Next."]);
  assert.deepEqual(splitSentences("**Do it now. Really.** Then go. Next."), ["**Do it now. Really.** Then go.", "Next."]);
  const text = "It costs $3.50 a day. J. Smith agrees. Inc. names stay whole.";
  assert.equal(splitSentences(text).join(" "), text);
});


// ─────────────── the FAQ ───────────────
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
