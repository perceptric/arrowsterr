// What tools/list tells Claude's and ChatGPT's directory reviews about each tool (src/lib/mcp/server.ts).
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { handleOne } = await import("../src/lib/mcp/server.ts");

type Listed = { name: string; title: string; annotations: Record<string, unknown> };
const reply = await handleOne({ db: {} as never, ws: "w", brandId: null }, { jsonrpc: "2.0", id: 1, method: "tools/list" });
const { tools } = reply!.result as { tools: Listed[] };

test("every tool has a title and says whether it reads, deletes or reaches outside", () => {
  for (const t of tools) {
    assert.ok(t.title, t.name);
    for (const hint of ["readOnlyHint", "destructiveHint", "openWorldHint"]) assert.equal(typeof t.annotations[hint], "boolean", `${t.name} ${hint}`);
  }
});

test("tools that overwrite, publish or delete are marked destructive", () => {
  assert.deepEqual(tools.filter((t) => t.annotations.destructiveHint).map((t) => t.name).sort(), ["publish_draft", "remove_from_content_plan", "update_content_plan", "update_draft"]);
});
