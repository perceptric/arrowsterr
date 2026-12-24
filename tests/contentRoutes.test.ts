import assert from "node:assert/strict";
import { test } from "node:test";
import { CONTENT_ALIASES, CONTENT_SLUGS, contentPageFromPath, forwardOldPlan, pieceAddress, pieceFromSearch, pieceHref, planScreenFromPath, SITES_SLUG } from "../src/lib/contentRoutes.ts";

test("content: each page opens at its own address", () => {
  assert.equal(contentPageFromPath("/content-plan"), "plan");
  assert.equal(contentPageFromPath("/content-plan/"), "plan");
  assert.equal(contentPageFromPath("/brand"), null);
  assert.equal(contentPageFromPath("/prompts"), null);
});

test("every old address opens the plan, on the closest screen", () => {
  for (const p of ["/calendar", "/drafts", "/library", "/content", "/agentic-writer", "/opportunities", "/editorial-calendar", "/topic-bank", "/plan", "/projects"]) assert.equal(contentPageFromPath(p), "plan", p);
  assert.equal(planScreenFromPath("/calendar"), "calendar");
  assert.equal(planScreenFromPath("/editorial-calendar/"), "calendar");
  assert.equal(planScreenFromPath("/opportunities"), "list");
  assert.equal(planScreenFromPath("/topic-bank"), "list");
  assert.equal(planScreenFromPath("/drafts"), "drafts");
  assert.equal(planScreenFromPath("/content-plan"), null); // the screen they last used
});

test("every old link opens its piece", () => {
  assert.deepEqual(pieceFromSearch("/editorial-calendar", "?item=c1"), { by: "item", id: "c1" });
  assert.deepEqual(pieceFromSearch("/drafts", "?item=c1&brand=b"), { by: "item", id: "c1" });
  assert.deepEqual(pieceFromSearch("/drafts", "?piece=b1"), { by: "brief", id: "b1" });
  assert.deepEqual(pieceFromSearch("/drafts", "?outline=b1"), { by: "brief", id: "b1" });
  assert.deepEqual(pieceFromSearch("/drafts", "?doc=d1&brand=b"), { by: "doc", id: "d1" });
  assert.deepEqual(pieceFromSearch("/content-plan", "?task=c1"), { by: "item", id: "c1" });
  assert.equal(pieceFromSearch("/content-plan", "?q=x"), null);
  assert.equal(pieceFromSearch("/prompts", "?item=c1"), null);
});

test("an old address is replaced by the plan's, and keeps its piece and brand", () => {
  assert.equal(forwardOldPlan("/calendar", ""), "/content-plan?screen=calendar");
  assert.equal(forwardOldPlan("/opportunities/", "?brand=b"), "/content-plan?brand=b&screen=list");
  assert.equal(forwardOldPlan("/plan", "?brand=b"), "/content-plan?brand=b");
  assert.equal(forwardOldPlan("/drafts", "?doc=d1&brand=b"), "/content-plan?doc=d1&brand=b");
  assert.equal(forwardOldPlan("/editorial-calendar", "?item=c1"), "/content-plan?item=c1");
  assert.equal(forwardOldPlan("/content-plan", "?item=c1"), null);
  assert.equal(forwardOldPlan("/prompts", ""), null);
});

test("a piece's address", () => {
  assert.equal(pieceHref("c1"), "/content-plan?item=c1");
  assert.equal(pieceAddress("c1", "?piece=b1&brand=b"), "/content-plan?item=c1&brand=b");
  assert.equal(pieceAddress("c1", "?task=c1"), "/content-plan?item=c1");
});

test("content: an alias never hides a page's own address", () => {
  for (const slug of Object.values(CONTENT_SLUGS)) assert.equal(CONTENT_ALIASES[slug], undefined, slug);
});

test("the sites page sits under the plan and isn't taken for the plan itself", () => {
  assert.equal(SITES_SLUG, "/content-plan/sites");
  assert.equal(contentPageFromPath(SITES_SLUG), null);
  assert.equal(forwardOldPlan(SITES_SLUG, ""), null);
});
