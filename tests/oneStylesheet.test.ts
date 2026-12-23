import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

// The app has one stylesheet (docs/brand.md). These checks fail when a second look gets stacked on top again.
const dir = new URL("../src/app/", import.meta.url);
const css = readFileSync(new URL("globals.css", dir), "utf8");

test("src/app holds one stylesheet", () => {
  const sheets = readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith(".css"));
  assert.deepEqual(sheets, ["globals.css"]);
});

test("globals.css imports Tailwind and nothing else", () => {
  const imports = [...css.matchAll(/@import\s+[^;]+;/g)].map((m) => m[0]);
  assert.deepEqual(imports, ['@import "tailwindcss";']);
});

test("no specificity tricks", () => {
  assert.equal(css.includes("#calm"), false, "an id added to a selector only to win");
  assert.equal(/:root\s+(:is\()?\.aw/.test(css), false, ":root added to a selector only to win");
});

test("component rules sit in the components layer, so a utility class always beats them", () => {
  const start = css.indexOf("\n@layer components {\n");
  assert.ok(start > 0, "globals.css wraps its rules in @layer components");
  const before = css.slice(0, start);
  // Above the layer: the tokens, the Tailwind theme and the base layer, nothing that styles a part.
  const parts = before.split("\n").filter((l) => /^\.aw\b/.test(l));
  assert.deepEqual(parts, []);
});

test("no class repeated to win", () => {
  assert.deepEqual(css.match(/\.([\w-]+)\.\1(?![\w-])/g) ?? [], []);
});

test("no rule redefines a Tailwind utility", () => {
  assert.equal(/\.aw \.text-body\b/.test(css), false, "text-body must mean the body color");
});

test("!important stays rare", () => {
  const count = css.match(/!important/g)?.length ?? 0;
  assert.ok(count <= 30, `${count} uses of !important. It is for print, reduced motion and beating an inline style.`);
});

test("each selector has one rule", () => {
  // Outside @media and @supports blocks, a selector list opens a rule once.
  // The Defaults section is the exception: its :where() rules are read in order.
  let depth = 0;
  const seen = new Map<string, number>();
  for (const line of css.split("\n")) {
    if (line === "@layer components {") continue; // the layer that holds every rule is not a block of its own
    const opens = line.match(/\{/g)?.length ?? 0;
    const closes = line.match(/\}/g)?.length ?? 0;
    if (depth === 0 && /^[.:\[a-z*]/i.test(line) && line.includes("{") && !line.startsWith("@") && !line.startsWith(":where(")) {
      const selector = line.slice(0, line.indexOf("{")).trim();
      seen.set(selector, (seen.get(selector) ?? 0) + 1);
    }
    depth += opens - closes;
  }
  const twice = [...seen].filter(([, n]) => n > 1).map(([s]) => s);
  assert.deepEqual(twice, []);
});

test("screens use the corner and shadow tokens", () => {
  const root = new URL("../src/", import.meta.url);
  const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".tsx"));
  const raw = /(?<=[\s"'`])(rounded(-[trbl]{1,2})?-(sm|md|lg|xl|2xl|3xl|\[\d+px\])|rounded|shadow-\[[^\]]*\]|shadow(-(sm|md|lg|xl|2xl))?)(?=[\s"'`])/g;
  const found: string[] = [];
  for (const f of files) {
    const text = readFileSync(new URL(f, root), "utf8");
    for (const line of text.split("\n")) {
      if (!line.includes("className")) continue;
      for (const m of line.match(raw) ?? []) if (m !== "rounded-[2px]") found.push(`${f}: ${m}`);
    }
  }
  assert.deepEqual(found, []);
});

test("one set of tokens", () => {
  // Older names for the same colors, sizes and shadows stay out. --text-* belongs to the eight type styles.
  const defined = [...css.matchAll(/(?:^|[;{\s])(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]);
  const old = defined.filter((n) => /^--(v10-|bg-|text-(?!(tiny|note|ui|lead|read|head|title|display)(--|$))|accent-|border-|shadow-(rest|menu|chip|hover|input|focus|modal)|space-)/.test(n) || /^--aw-(r-|fs-|w-|brand|ink|body|muted|faint|rule|line|paper|surface|pos|neg|warn|font|ease|fast)/.test(n));
  assert.deepEqual(old, []);
  assert.equal(css.includes("corner-shape"), false, "corners are plain rounded corners");
});

test("screens use the Button component", () => {
  // A <button> that only wears aw-btn classes should be <Button>. Links and labels that look like buttons use buttonClass().
  const root = new URL("../src/components/", import.meta.url);
  const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".tsx") && f !== "ui.tsx");
  const found: string[] = [];
  for (const f of files) {
    const text = readFileSync(new URL(f, root), "utf8");
    if (/<button\b[^>]*\sclassName="aw-btn aw-btn--(primary|secondary|ghost|danger)[^"]*"/.test(text)) found.push(f);
  }
  assert.deepEqual(found, []);
});

test("screens don't force Tailwind classes with !", () => {
  // Since the rules sit in @layer components, a class wins without !. One stays where two classes on the same cell compete.
  const root = new URL("../src/", import.meta.url);
  const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".tsx"));
  // A Tailwind class ending in "!": matches "text-[13px]!" and "mb-0!", not "x!" or "a.b!".
  const forced = /(?<=[\s"'`])(?:[a-z0-9-]+:)*-?[a-z]+-[a-z0-9\-[\]./%#]*!(?=[\s"'`])/g;
  const found = files.flatMap((f) => (readFileSync(new URL(f, root), "utf8").match(forced) ?? []).map((m) => `${f}: ${m}`));
  assert.deepEqual(found, ["components/research/CalendarGrid.tsx: bg-brand-pale!"]);
});

test("words use the eight type styles", () => {
  // text-tiny, note, ui, lead, read, head, title and display (docs/brand.md, Type). The report PDF pages set their own.
  const root = new URL("../src/", import.meta.url);
  const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".tsx"));
  const raw = /(?<=[\s"'`:])text-(\[(\d|clamp)[^\]]*\]|xs|sm|base|lg|[2-9]?xl)(?=[\s"'`])/g;
  const found = files.flatMap((f) => (readFileSync(new URL(f, root), "utf8").match(raw) ?? []).map((m) => `${f}: ${m}`));
  assert.deepEqual(found, []);
});

test("classes carry no raw colors", () => {
  const root = new URL("../src/", import.meta.url);
  const files = readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".tsx"));
  const raw = /(?<=[\s"'`:])(bg|text|border|ring|fill|stroke|from|to|via)-\[#[0-9a-f]{3,8}\]/gi;
  const found = files.flatMap((f) => (readFileSync(new URL(f, root), "utf8").match(raw) ?? []).map((m) => `${f}: ${m}`));
  assert.deepEqual(found, []);
});

test("a part never styles the plain tags of whatever sits inside it", () => {
  // ".aw-frame p" or ".aw-page table" reach into other parts: that is how one part breaks another.
  const found = [...css.matchAll(/^\.(aw-frame|aw-page[\w-]*|aw-shell|aw-work|aw-stack|aw-desk|aw-well) (?!> )(p|h[1-6]|a|ul|ol|li|table|t[dhr]|button|input|select|svg|span|div)\b[^{]*\{/gm)].map((m) => m[0]);
  assert.deepEqual(found, []);
});
