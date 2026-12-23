// Zippie's skills and their moving pictures (docs/brand.md, Figures).
import assert from "node:assert/strict";
import { test } from "node:test";
import * as stock from "@lucasmarkes/hairline";
import * as sheet from "../src/lib/hairline/figures/sheet.ts";
import * as solids from "../src/lib/hairline/figures/solids.ts";
import * as things from "../src/lib/hairline/figures/things.ts";
import * as visits from "../src/lib/hairline/figures/visits.ts";
import { figureOf, OWN, SKILL_FIGURES, STOCK } from "../src/lib/skillFigures.ts";
import { SYSTEM_SKILLS } from "../src/lib/skills/system.ts";

test("every system skill has its own line in the map", () => {
  assert.deepEqual(SYSTEM_SKILLS.filter((s) => !SKILL_FIGURES[s.slug]).map((s) => s.slug), []);
});

test("the map names no skill that is gone", () => {
  const slugs = new Set(SYSTEM_SKILLS.map((s) => s.slug));
  assert.deepEqual(Object.keys(SKILL_FIGURES).filter((s) => !slugs.has(s)), []);
});

test("every Hairline figure in the list is one the package has", () => {
  assert.deepEqual(STOCK.filter((n) => typeof (stock as Record<string, unknown>)[n] !== "function"), []);
});

test("every figure of ours is drawn", () => {
  const ours: Record<string, unknown> = { ...sheet, ...solids, ...things, ...visits };
  assert.deepEqual(OWN.filter((n) => typeof ours[n] !== "function"), []);
});

test("a copied skill keeps its picture, and a new one gets Zippie", () => {
  assert.equal(figureOf({ slug: "broken-links-copy" }), "chain");
  assert.equal(figureOf({ slug: "how-we-write" }), "zippie");
});
