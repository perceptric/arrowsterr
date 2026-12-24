// Writing with your own AI (src/lib/ownAi.ts): the message it copies and the apps it knows.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AI_APPS, writePrompt } from "../src/lib/ownAi.ts";

const ask = { keyword: "nps survey", brand: "Momos" };

test("every tool the message names is one the server has", () => {
  const tools = readFileSync("src/lib/mcp/draftTools.ts", "utf8");
  const named = new Set([...writePrompt({ ...ask, to: "live" }).matchAll(/\b[a-z]+(?:_[a-z]+)+\b/g)].map((m) => m[0]));
  assert.ok(named.size >= 6);
  for (const t of named) assert.ok(tools.includes(`name: "${t}"`), `${t} isn't a tool`);
});

test("only the choice to publish publishes, and going live asks first", () => {
  assert.match(writePrompt(ask), /Don't publish it/);
  assert.doesNotMatch(writePrompt(ask), /publish_draft/);
  assert.match(writePrompt({ ...ask, to: "site" }), /publish_draft.*Don't put it live/);
  assert.match(writePrompt({ ...ask, to: "live" }), /ask me if it's ready.*live set to true/);
});

test("each app is told apart by the name it signs in with", () => {
  const find = (name: string) => AI_APPS.filter((a) => a.match.test(name)).map((a) => a.id);
  assert.deepEqual(find("Claude (connected app)"), ["claude"]);
  assert.deepEqual(find("Claude Code (connected app)"), ["claude-code"]);
  assert.deepEqual(find("ChatGPT (connected app)"), ["chatgpt"]);
  assert.deepEqual(find("Cursor (connected app)"), ["cursor"]);
});
