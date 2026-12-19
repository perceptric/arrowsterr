// Zippie's tool list. Claude refuses a request when two tools share a name, and then every message fails
// (Dec 2026: get_site_analytics came from both zippieTools.ts and the MCP tools).
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { toolDefs, uniqueTools } = await import("../src/lib/ask.ts");

test("every tool Zippie sends has its own name, for viewers, editors and with visuals on", () => {
  for (const canEdit of [false, true]) {
    for (const visuals of [false, true]) {
      const names = toolDefs(canEdit, visuals).map((t) => t.name);
      const twice = names.filter((n, i) => names.indexOf(n) !== i);
      assert.deepEqual(twice, [], `sent twice (canEdit ${canEdit}, visuals ${visuals}): ${twice.join(", ")}`);
    }
  }
});

test("Zippie's own get_site_analytics wins over the MCP one", () => {
  const t = toolDefs(true, true).find((x) => x.name === "get_site_analytics");
  assert.ok(t);
  assert.match(t.description ?? "", /refresh_candidates/);
});

test("uniqueTools keeps the first tool of each name", () => {
  assert.deepEqual(uniqueTools([{ name: "a", v: 1 }, { name: "b", v: 2 }, { name: "a", v: 3 }]), [{ name: "a", v: 1 }, { name: "b", v: 2 }]);
});
