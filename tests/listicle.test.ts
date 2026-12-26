import { test } from "node:test";
import assert from "node:assert/strict";
import { listicleSlug, planSlug, plural } from "../src/lib/listicle.ts";

test("nouns go plural the way English does, and mass nouns stay", () => {
  assert.deepEqual(["agency", "service", "coach", "box", "consultant", "services", "class", "seo", "marketing", "2026"].map(plural), ["agencies", "services", "coaches", "boxes", "consultants", "services", "classes", "seo", "marketing", "2026"]);
});

test("bottom-of-funnel keywords get a best- listicle slug with the right noun made plural", () => {
  assert.equal(listicleSlug("seo agency"), "best-seo-agencies");
  assert.equal(listicleSlug("ai seo agency"), "best-ai-seo-agencies");
  assert.equal(listicleSlug("enterprise seo services"), "best-enterprise-seo-services");
  assert.equal(listicleSlug("seo consultant for small business"), "best-seo-consultants-for-small-business");
  assert.equal(listicleSlug("digital marketing agency for startups"), "best-digital-marketing-agencies-for-startups");
  assert.equal(listicleSlug("affordable seo packages"), "best-affordable-seo-packages");
  assert.equal(listicleSlug("seo for financial advisors"), "best-seo-for-financial-advisors");
  assert.equal(listicleSlug("b2b lead generation agency"), "best-b2b-lead-generation-agencies");
  assert.equal(listicleSlug("answer engine optimization services"), "best-answer-engine-optimization-services");
});

test("keywords that already rank or compare keep their words", () => {
  assert.equal(listicleSlug("best crm for startups"), "best-crm-for-startups");
  assert.equal(listicleSlug("top seo tools"), "top-seo-tools");
  assert.equal(listicleSlug("ahrefs vs semrush"), "ahrefs-vs-semrush");
  assert.equal(listicleSlug("semrush alternatives"), "semrush-alternatives");
  assert.equal(listicleSlug(""), "");
});

test("the Content Plan suggests a listicle slug only for bottom-of-funnel keywords", () => {
  assert.equal(planSlug("seo agency", "bofu"), "best-seo-agencies");
  assert.equal(planSlug("what is seo", "tofu"), "what-is-seo");
  assert.equal(planSlug("seo agency", null), "seo-agency");
});

test("list keywords are listicles whatever their stage", async () => {
  const { isListicle } = await import("../src/lib/listicle.ts");
  assert.equal(isListicle("freshdesk alternatives", "tofu"), true);
  assert.equal(isListicle("zendesk vs freshdesk", null), true);
  assert.equal(isListicle("what is agentic ai", "tofu"), false);
  assert.equal(isListicle("seo agency", "bofu"), true);
});

test("a BOFU brief's slug is the listicle slug, whatever came back; other briefs keep theirs", async () => {
  const { cleanBrief } = await import("../src/lib/writerBrief.ts");
  const raw = { h1: "SEO Agencies", slug: "seo-agency-guide", outline: [{ h2: "One", points: [], h3: [], sources: [] }] };
  const research = { sources: [], questions: [], engines: [] };
  assert.equal(cleanBrief(raw, research, [], { model: "m", at: "", keyword: "seo agency", stage: "bofu" }).slug, "best-seo-agencies");
  assert.equal(cleanBrief(raw, research, [], { model: "m", at: "", keyword: "seo agency", stage: "mofu" }).slug, "seo-agency-guide");
  assert.equal(cleanBrief(raw, research, [], { model: "m", at: "", keyword: "seo agency" }).slug, "seo-agency-guide");
});

test("a page's options are counted from its title, or its numbered headings", async () => {
  const { optionCount } = await import("../src/lib/listicle.ts");
  const page = (title: string, n = 0) => ({ title, headings: Array.from({ length: n }, (_, i) => `${i + 1}. Tool ${i}`) });
  assert.equal(optionCount(page("15 Best Freshdesk Alternatives in 2026")), 15);
  assert.equal(optionCount(page("Freshdesk alternatives", 9)), 9);
});

test("the brief shows the bar to beat and no fixed H2 count", async () => {
  const { barText } = await import("../src/lib/writerBrief.ts");
  const src = (position: number, title: string, words: number) => ({ url: `https://s${position}.com`, title, domain: `s${position}.com`, kind: "serp" as const, position, words, headings: ["1. A", "2. B", "Pricing"], body: "" });
  const t = barText([src(2, "Two", 3000), src(1, "14 Best Freshdesk Alternatives", 4200)]);
  assert.match(t, /^The bar to beat/);
  assert.match(t, /- #1 s1\.com: 4,200 words, 3 headings, 14 options listed\n- #2 s2\.com: 3,000 words, 3 headings, 2 options listed/);
  assert.equal(barText([]), "");
});
