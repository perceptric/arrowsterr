// Zippie in 3D and the loading picture (docs/brand.md, Zippie).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { THROB } from "../src/lib/hairline/throbber.ts";
import { FRAGMENT } from "../src/lib/zippie3d/shader.ts";
import { EYE, frontAt, TIE } from "../src/lib/zippie3d/shape.ts";

test("his measures reach the shader as numbers", () => {
  assert.doesNotMatch(FRAGMENT, /NaN|undefined|Infinity/);
  assert.match(FRAGMENT, new RegExp(`vec2\\(${EYE[0].toFixed(3)}, ${EYE[1].toFixed(3)}\\)`));
});

test("his eyes and bow tie sit in front of his edges", () => {
  assert.ok(frontAt(EYE) > frontAt([60, 0]));
  assert.ok(frontAt(TIE) > frontAt([60, 0]));
});

test("Zippie is never a line drawing", () => {
  const dir = new URL("../src/lib/hairline/figures/", import.meta.url);
  for (const f of readdirSync(dir)) assert.doesNotMatch(readFileSync(new URL(f, dir), "utf8"), /id: "zippie"/, f);
});

test("the loading picture is nine blocks, back to front", () => {
  assert.equal(THROB.length, 9);
  assert.deepEqual(THROB.map((b) => b.wave), [0, 1, 1, 2, 2, 2, 3, 3, 4]);
  for (const b of THROB) assert.doesNotMatch(b.sil + b.lip, /NaN/);
});
