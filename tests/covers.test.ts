import assert from "node:assert/strict";
import { test } from "node:test";
import { clusterTone, coverFor, COVERS } from "../src/lib/covers.ts";

test("20 covers, each with lines and one highlight", () => {
  assert.equal(COVERS.length, 20);
  assert.equal(new Set(COVERS.map((c) => c.name)).size, 20);
  for (const c of COVERS) assert.ok(c.lines.startsWith("M") && c.accent.startsWith("M") && !/NaN|undefined/.test(c.lines + c.accent), c.name);
});
test("a piece keeps its cover, even after more covers are added", () => {
  assert.equal(coverFor("3f2504e0-4f89-41d3-9a0c-0305e82c3301", null), 16);
  assert.equal(coverFor("6ba7b810-9dad-11d1-80b4-00c04fd430c8", null), 17);
  assert.equal(coverFor("a", 3), 3);
  assert.equal(coverFor("a", 99), 17); // a cover that no longer exists falls back
});
test("a cluster's tone comes from its id, never its order", () => {
  assert.equal(clusterTone(null), 0);
  assert.equal(clusterTone("3f2504e0-4f89-41d3-9a0c-0305e82c3301"), 2);
  assert.equal(clusterTone("6ba7b810-9dad-11d1-80b4-00c04fd430c8"), 3);
});
