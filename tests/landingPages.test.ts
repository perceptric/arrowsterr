// The landing pages Zippie and the writer learn from (landingPages.ts): 50 real ones, five or so of each kind, the right
// ones picked for a keyword, and a landing page piece told apart from an article all the way to the draft.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isLanding, LANDING_KINDS, LANDING_PAGES, landingFor, landingKind, landingText } from "../src/lib/landingPages.ts";
import { cleanBrief, type WriterBrief, type WriterContext } from "../src/lib/writerBrief.ts";
import { articlePrompt, samplesBriefPrompt } from "../src/lib/writerSamples.ts";

test("50 different pages, at least four of each kind, each complete", () => {
  assert.equal(LANDING_PAGES.length, 50);
  assert.equal(new Set(LANDING_PAGES.map((p) => p.url)).size, 50);
  for (const k of LANDING_KINDS) assert.ok(LANDING_PAGES.filter((p) => p.kind === k).length >= 4, k);
  for (const p of LANDING_PAGES) {
    assert.match(p.url, /^https:\/\/[^ ]+$/, p.url);
    assert.ok(p.h1 && p.h1.length <= 130 && p.search && p.opening && p.borrow && p.words > 0, p.url);
    assert.ok(p.sections.length >= 5 && p.sections.length <= 12, p.url);
    assert.ok(!/arrowsterr/i.test(JSON.stringify(p)), p.url);
  }
});

test("a keyword gets the kind of page it asks for", () => {
  const kinds = {
    "invoicing software": "product", "hubspot vs salesforce": "comparison", "quickbooks alternative": "alternative", "quickbooks alternatives for contractors": "alternative", "free invoice template": "template",
    "roof repair in austin, tx": "local", "emergency plumber near me": "local", "bookkeeping services": "service", "accounting software for restaurants": "industry", "invoicing software for freelancers": "use-case", "receipt scanner app": "feature", "buy standing desk": "store",
  };
  for (const [k, kind] of Object.entries(kinds)) {
    assert.equal(landingKind(k), kind, k);
    const got = landingFor(k);
    assert.equal(got.length, 6, k);
    assert.equal(got[0].kind, kind, k);
  }
  assert.ok(landingText("quickbooks alternative").includes("Take no sentences"));
});

const ctx = { brand: { name: "Acme", domain: "acme.com" }, voice: null, kit: null, guidelines: null, sitemap: [], stage: "bofu" } as WriterContext;
const b = { keyword: "quickbooks alternative", notes: "", note: null };

test("a landing page is planned and written as one, and an article never hears about them", () => {
  assert.ok(isLanding({ extra: { format: "landing" } }) && !isLanding({ extra: { format: null } }) && !isLanding({ extra: null }) && !isLanding(null));
  const page = samplesBriefPrompt(b, { ...ctx, landing: true }, undefined, [], []);
  assert.ok(page.includes("<landing_pages>") && page.includes("Plan a landing page on") && page.includes("never make one up"));
  assert.ok(!page.includes("wants options to choose from"));
  const article = samplesBriefPrompt(b, ctx, undefined, [], []);
  assert.ok(!/landing/i.test(article) && article.includes("wants options to choose from"));

  const made = (landing: boolean) => {
    const brief = cleanBrief({ h1: "The QuickBooks alternative for small teams", slug: "quickbooks-alternative", outline: [{ h2: "What you get", points: ["x"], h3: [] }] }, { sources: [], questions: [], engines: [] } as never, [], { model: "m", at: "2026-12-27", keyword: b.keyword, stage: "bofu", landing });
    return landing ? ({ ...brief, landing: true } as WriterBrief) : brief;
  };
  assert.equal(made(true).slug, "quickbooks-alternative");
  assert.ok(articlePrompt(made(true), "Acme", "", null).includes("write the whole landing page for Acme"));
  assert.ok(articlePrompt(made(false), "Acme", "", null).includes("write the whole article for Acme"));
});
