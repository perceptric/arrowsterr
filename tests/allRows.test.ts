import { test } from "node:test";
import assert from "node:assert/strict";
import { allRows } from "../src/lib/allRows.ts";

const table = (n: number, asked: [number, number][] = []) => (from: number, to: number) => {
  asked.push([from, to]);
  return Promise.resolve({ data: Array.from({ length: n }, (_, i) => i).slice(from, to + 1), error: null });
};

test("a long table is read to its end, each row once", async () => {
  const asked: [number, number][] = [];
  const { data } = await allRows(table(2300, asked));
  assert.deepEqual(data, Array.from({ length: 2300 }, (_, i) => i));
  assert.deepEqual(asked, [[0, 999], [1000, 1999], [2000, 2999]]);
});

test("a short table takes one read", async () => {
  const asked: [number, number][] = [];
  assert.equal((await allRows(table(40, asked))).data.length, 40);
  assert.equal(asked.length, 1);
});

test("an error on a later page fails the whole read, so nobody works from half a plan", async () => {
  const res = await allRows((from) => Promise.resolve(from ? { data: null, error: { message: "down" } } : { data: Array(1000).fill(0), error: null }));
  assert.deepEqual(res, { data: [], error: { message: "down" } });
});
