// The / menu holds still under a resting pointer. Its height once followed the picked skill's description, so a pointer
// between two names moved the list, which picked the other name, which moved it back, many times a second.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const css = read("src/app/globals.css"), menu = read("src/components/zippie/Composer.tsx");

test("the list has a set height, so the menu is as tall for every skill", () => {
  const rule = /^\.zp-slash__list \{([^}]*)\}/m.exec(css)?.[1] ?? "";
  assert.match(rule, /(^|[ ;])height: calc\(min\(440px, 58vh\) - 41px\);/);
});

test("only a pointer that moves picks a skill", () => {
  assert.ok(!menu.includes("onMouseEnter"));
  assert.ok(menu.includes("onMouseMove={() => s !== sel"));
});

test("pointing at a skill never scrolls the list", () => {
  const effect = /useEffect\(\(\) => \{\s*list\.current[\s\S]*?\}, \[([^\]]*)\]\);/.exec(menu)?.[1];
  assert.equal(effect, "menu?.q");
});
