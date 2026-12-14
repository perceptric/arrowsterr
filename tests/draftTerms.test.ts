// The editor's bar (src/lib/draftTerms.ts): term counts with plurals, ranges from Google's top pages, one content
// score for the draft and the top pages, the typical length, and which searcher questions a draft answers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { answered, barOf, barPages, contentScore, countTerm, sameSource, termRanges, termState } from "../src/lib/draftTerms.ts";

test("a term counts in any case, with plurals and accents, and never inside another word", () => {
  assert.equal(countTerm("CRM tools beat a CRM tool. crm-tool!", "CRM tool"), 3);
  assert.equal(countTerm("Small companies and one company", "company"), 2);
  assert.equal(countTerm("Café owners", "cafe"), 1);
  assert.equal(countTerm("scrmble the scrm", "crm"), 0);
  assert.equal(countTerm("anything", "  "), 0);
});

test("a range is the middle half of the counts on pages that use the term, and importance is how many do", () => {
  const bodies = ["crm crm", "crm crm crm crm", "crm", "nothing here", "crm crm crm"];
  const [r] = termRanges(["CRM", "crm"], bodies);
  assert.deepEqual(r, { term: "CRM", pages: 4, low: 2, high: 3, importance: 3 });
  const [rare] = termRanges(["pipeline"], ["a pipeline", "b", "c", "d", "e"]);
  assert.equal(rare.importance, 1);
  assert.equal(rare.low, 1);
  const [none] = termRanges(["zebra"], ["a", "b"]);
  assert.deepEqual(none, { term: "zebra", pages: 0, low: 1, high: 1, importance: 1 });
});

test("a count is missing, under, good or over its range", () => {
  const r = { low: 2, high: 4 };
  assert.equal(termState(0, r), "missing");
  assert.equal(termState(1, r), "under");
  assert.equal(termState(4, r), "good");
  assert.equal(termState(6, r), "good");
  assert.equal(termState(7, r), "over");
});

test("the content score weighs each term by importance and gives part credit below the range", () => {
  const ranges = [
    { term: "crm", pages: 5, low: 2, high: 3, importance: 3 as const },
    { term: "pipeline", pages: 1, low: 1, high: 1, importance: 1 as const },
  ];
  assert.equal(contentScore("crm crm pipeline", ranges), 100);
  assert.equal(contentScore("crm", ranges), Math.round((100 * 1.5) / 4));
  assert.equal(contentScore("nothing", ranges), 0);
  assert.equal(contentScore("crm", []), 0);
});

test("the bar reads Google's top pages with text in rank order, scores each one and finds the typical length", () => {
  const pages = [
    { url: "https://b.com/x", kind: "serp", position: 2, words: 2000, body: "crm crm pipeline" },
    { url: "https://www.a.com/x/", kind: "serp", position: 1, words: 1000, body: "crm" },
    { url: "https://c.com", kind: "serp", position: 3, words: 3000, body: "" },
    { url: "https://ai.com", kind: "ai", position: null, words: 900, body: "crm crm crm" },
  ];
  assert.deepEqual(
    barPages(pages).map((p) => p.url),
    ["https://www.a.com/x/", "https://b.com/x"],
  );
  const bar = barOf(["crm", "pipeline"], pages, [
    { n: 1, url: "https://a.com/x" },
    { n: 2, url: "https://b.com/x" },
  ]);
  assert.equal(bar.pages, 2);
  assert.deepEqual(bar.words, { low: 1300, high: 1800 });
  assert.equal(bar.scores.length, 2);
  assert.equal(bar.scores[1].score, 100);
  assert.ok(bar.average !== null && bar.average < 100);
  assert.deepEqual(barOf([], [], []).words, null);
  const cited = barOf(["crm"], pages, [{ n: 1, url: "https://a.com/x" }, { n: 2, url: "https://b.com/x" }], [
    { engine: "ChatGPT", cited: ["https://a.com/x?ref=1"] },
    { engine: "Perplexity", cited: ["https://a.com/x", "https://z.com"] },
  ]);
  assert.deepEqual(cited.cites, [{ n: 1, engines: ["ChatGPT", "Perplexity"] }]);
});

test("a question is answered by a heading that asks it, or by one section with its main words", () => {
  const sections = [
    { heading: "Pricing", text: "Plans start at $10 a month." },
    { heading: "How much does HubSpot cost?", text: "" },
  ];
  assert.equal(answered("How much does HubSpot cost", sections), true);
  assert.equal(answered("Is Pipedrive good for agencies", [{ heading: "Agencies", text: "Pipedrive works well for small agencies." }]), true);
  assert.equal(answered("Is Pipedrive good for agencies", [{ heading: "A", text: "Pipedrive" }, { heading: "B", text: "agencies good" }]), false);
});

test("a link matches a source without its scheme, www, query or trailing slash", () => {
  assert.equal(sameSource("https://www.a.com/x/?utm=1", "http://a.com/x"), true);
  assert.equal(sameSource("", ""), false);
  assert.equal(sameSource("https://a.com/x", "https://a.com/y"), false);
});
