import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { APP_PAGES, appPageOf, appPath, linkRules } from "../src/lib/appPages.ts";
import { CONTENT_SLUGS, SITES_SLUG } from "../src/lib/contentRoutes.ts";

test("every page Zippie links to has an address the app knows", () => {
  const app = readFileSync(new URL("../src/components/App.tsx", import.meta.url), "utf8") + readFileSync(new URL("../src/lib/contentRoutes.ts", import.meta.url), "utf8");
  for (const { path } of APP_PAGES) {
    const page = path.split("?")[0]!;
    // Settings tabs are one page, with the tab as the last part.
    const known = page.startsWith("/settings/") ? app.includes('"/settings"') || app.includes("/settings") : [...Object.values(CONTENT_SLUGS), SITES_SLUG].includes(page) || app.includes(`"${page}"`);
    assert.ok(known, `${path} isn't a page of the app`);
  }
});

test("a link to a page of the app opens in place, written short or in full", () => {
  assert.equal(appPath("/prompts"), "/prompts");
  assert.equal(appPath("https://app.arrowsterr.com/content-plan?item=abc"), "/content-plan?item=abc");
  assert.equal(appPageOf("/automations?show=reports")?.name, "Emailed reports");
  assert.equal(appPageOf("/content-plan?item=abc")?.name, "Content plan");
});

test("anything else is never opened as a page", () => {
  for (const bad of ["/admin", "//evil.com/prompts", "https://evil.com/prompts", "http://app.arrowsterr.com/prompts", "javascript:alert(1)", "/prompts/../api/ask", "/\\evil.com"]) assert.equal(appPath(bad), null, bad);
});

test("a link keeps only the parts that say where to go", () => {
  assert.equal(appPath("/content-plan?item=abc&checkout=pro&brand=x"), "/content-plan?item=abc");
});

test("Zippie is told every address", () => {
  for (const p of APP_PAGES) assert.ok(linkRules().includes(p.path));
});
