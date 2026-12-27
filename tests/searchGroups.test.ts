import { test } from "node:test";
import assert from "node:assert/strict";
import { groupSearches, searchKey } from "../src/lib/searchGroups.ts";

test("searches that ask the same thing share a group, and their volumes add up", () => {
  const groups = groupSearches([
    { keyword: "what are ai agent", volume: 6600 },
    { keyword: "how to build an ai agent", volume: 3600 },
    { keyword: "what is ai agent", volume: 2900 },
    { keyword: "how to create an ai agent", volume: 2400 },
    { keyword: "what is an agent in ai", volume: 1900 },
    { keyword: "how does ai agent work", volume: 880 },
    { keyword: "how does ai agent works", volume: 880 },
    { keyword: "What is AI agent", volume: null },
  ]);
  assert.deepEqual(
    groups.map((g) => [g.top, g.volume, g.searches.length]),
    [
      ["what are ai agent", 11400, 3],
      ["how to build an ai agent", 6000, 2],
      ["how does ai agent work", 1760, 2],
    ],
  );
  assert.equal(searchKey("How to make an AI agent?"), searchKey("how to build ai agents"));
});
