import assert from "node:assert/strict";
import { test } from "node:test";
import { monthRanges } from "../src/lib/research.ts";

test("a domain's chart offers only the timeframes its history can fill", () => {
  const ids = (months: number) => monthRanges(months).map((r) => r.id);
  assert.deepEqual(ids(4), [6]);
  assert.deepEqual(ids(6), [6]);
  assert.deepEqual(ids(7), [6, 12]);
  assert.deepEqual(ids(13), [6, 12, 24]);
  assert.deepEqual(ids(24), [6, 12, 24]);
  assert.deepEqual(ids(75), [6, 12, 24, 0]);
});
