// The Content plan's working titles (src/lib/planTitles.ts): plain search titles, never punchy ones.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanTitles, goodTitle, pieceTitle, plainTitle, TITLE_RULES, titlesPrompt } from "../src/lib/planTitles.ts";

test("a keyword reads as a title until one is written", () => {
  assert.equal(plainTitle("ai guest experience restaurants"), "AI Guest Experience Restaurants");
  assert.equal(plainTitle("how to respond to google reviews"), "How to Respond to Google Reviews");
  assert.equal(plainTitle("hubspot vs salesforce crm"), "HubSpot vs Salesforce CRM");
  assert.equal(plainTitle("what is reputation management"), "What Is Reputation Management?");
  assert.equal(plainTitle("Momos pricing"), "Momos Pricing");
});

test("a saved title wins over the keyword", () => {
  assert.equal(pieceTitle({ keyword: "ticketing system features", extra: { title: "Ticketing System Features: What to Look For" } }), "Ticketing System Features: What to Look For");
  assert.equal(pieceTitle({ keyword: "ticketing system features", extra: {} }), "Ticketing System Features");
});

test("punchy, long, off-keyword and made-up titles are refused", () => {
  const k = "online reputation management franchises";
  assert.ok(goodTitle("Online Reputation Management for Franchises: How It Works", k));
  assert.ok(!goodTitle("The Ultimate Online Reputation Management Guide for Franchises", k), "hype");
  assert.ok(!goodTitle("Your Reviews Are Costing You Customers", k), "no keyword");
  assert.ok(!goodTitle("11 Online Reputation Management Tips for Franchises", k), "a number nobody checked");
  assert.ok(!goodTitle("Online Reputation Management for Franchises: Everything There Is to Learn About It", k), "too long");
  assert.ok(goodTitle("Best Growth Hacks for Restaurants", "growth hacks restaurants"), "a word in the search itself is fine");
});

test("each keyword gets a title, and a bad or missing one falls back to the keyword", () => {
  const out = cleanTitles({ titles: [{ n: 1, title: "Ticketing System Features — What to Look For" }, { n: 2, title: "Stop Losing Guests!" }] }, ["ticketing system features", "guest feedback software", "nps survey"]);
  assert.deepEqual(out, ["Ticketing System Features: What to Look For", "Guest Feedback Software", "NPS Survey"]);
  assert.deepEqual(cleanTitles(null, ["nps survey"]), ["NPS Survey"]);
});

test("the prompt carries the rules and every search", () => {
  const text = titlesPrompt("Momos", [{ keyword: "nps survey", intent: "informational", stage: "tofu" }]);
  assert.ok(text.includes(TITLE_RULES));
  assert.match(text, /1\. nps survey \(informational, tofu\)/);
});
