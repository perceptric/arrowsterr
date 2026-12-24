import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chatIcon } from "../src/lib/chatIcon.ts";

test("where a chat came from picks its icon first", () => {
  assert.equal(chatIcon({ title: "Autopilot · Dec 23", kind: "autopilot" }), "bot");
  assert.equal(chatIcon({ title: "Traffic report", task_id: "x" }), "zap");
  assert.equal(chatIcon({ title: "quiet standing desk motor" }, true), "pen");
});

test("else its name does, and a name that says nothing gets the chat bubble", () => {
  assert.equal(chatIcon({ title: "Competitor teardown: Deskly" }), "competitors");
  assert.equal(chatIcon({ title: "Weekly visibility check" }), "radar");
  assert.equal(chatIcon({ title: "Site health check" }), "pulse");
  assert.equal(chatIcon({ title: "Why did rankings drop in December" }), "trend");
  assert.equal(chatIcon({ title: "Thinking about lunch" }), "voice"); // "link" only counts at the start of a word
  assert.equal(chatIcon({ title: "Xin chào" }), "voice");
});

test("every icon it can pick is drawn", () => {
  const drawn = readFileSync(new URL("../src/components/NavIcon.tsx", import.meta.url), "utf8");
  const src = readFileSync(new URL("../src/lib/chatIcon.ts", import.meta.url), "utf8");
  // An icon's name at the start of a topic line: matches ["pen", [, rejects "write", in its words. https://regex101.com/?regex=%5C%5B%22%28%5Cw%2B%29%22%2C%20%5C%5B&testString=%5B%22pen%22%2C%20%5B%22write%22%5D%5D
  const names = [...src.matchAll(/\["(\w+)", \[/g)].map((m) => m[1]);
  for (const n of [...names, "bot", "zap", "voice"]) assert.ok(drawn.includes(`  ${n}: '`), n);
});
