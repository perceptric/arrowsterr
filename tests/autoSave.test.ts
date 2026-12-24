import { test } from "node:test";
import assert from "node:assert/strict";
import { autoSaver } from "../src/lib/autoSave.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("several quick changes make one save, of the last one", async () => {
  const saved: string[] = [];
  const s = autoSaver(10);
  for (const v of ["a", "ab", "abc"]) s.queue(async () => saved.push(v));
  await wait(40);
  assert.deepEqual(saved, ["abc"]);
  assert.equal(s.unsaved(), false);
});

test("leaving right after a change still saves it", async () => {
  const saved: string[] = [];
  const s = autoSaver(10_000);
  s.queue(async () => saved.push("last words"));
  await s.flush();
  assert.deepEqual(saved, ["last words"]);
});

test("a failed save keeps the change, and the next try sends it", async () => {
  let down = true;
  let saved = "";
  const s = autoSaver(10_000);
  s.queue(async () => {
    if (down) throw new Error("no connection");
    saved = "kept";
  });
  await assert.rejects(s.flush());
  assert.equal(s.unsaved(), true);
  down = false;
  await s.flush();
  assert.equal(saved, "kept");
  assert.equal(s.unsaved(), false);
});

test("a change made while a save is on its way goes out after it", async () => {
  const order: string[] = [];
  const s = autoSaver(10_000);
  s.queue(async () => {
    await wait(20);
    order.push("old");
  });
  const first = s.flush();
  await wait(5);
  s.queue(async () => order.push("new"));
  await Promise.all([first, s.flush()]);
  assert.deepEqual(order, ["old", "new"]);
  assert.equal(s.unsaved(), false);
});

test("a deleted page saves nothing on leaving", async () => {
  let saves = 0;
  const s = autoSaver(10_000);
  s.queue(async () => saves++);
  s.drop();
  await s.flush();
  assert.equal(saves, 0);
});
