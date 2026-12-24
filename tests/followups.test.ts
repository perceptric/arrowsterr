import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanFollowups, FOLLOWUPS, FOLLOWUPS_BLOCK, followupsPrompt, savedFollowups } from "../src/lib/followups.ts";
import { cleanHistory } from "../src/lib/claudeRequest.ts";

const LONG = 400;

test("follow-ups are cleaned before they show", () => {
  assert.deepEqual(cleanFollowups('1. Rewrite the homepage intro\n- "Which pages slipped most?"\n\n**3 pages to fix first**'), ["Rewrite the homepage intro", "Which pages slipped most?", "3 pages to fix first"]);
  assert.deepEqual(cleanFollowups("Why did we drop?\nwhy did we drop?\nFix it now please", "Why did we drop?"), ["Fix it now please"]);
  assert.deepEqual(cleanFollowups(`ok\n${"word ".repeat(LONG)}`), []);
  assert.equal(cleanFollowups("First one here\nSecond one here\nThird one here\nFourth one here").length, FOLLOWUPS);
});

test("the prompt reads the end of a long answer, and a viewer is never offered changes", () => {
  const p = followupsPrompt("Why?", `${"x".repeat(10_000)}THE END`, false);
  assert.match(p, /THE END/);
  assert.match(p, /can only view/);
  assert.doesNotMatch(followupsPrompt("Why?", "Because", true), /can only view/);
});

test("saved follow-ups come back with the chat and never reach Claude", () => {
  const content = [{ type: "text", text: "Your traffic grew." }, { type: FOLLOWUPS_BLOCK, items: ["Which pages grew?", 4] }];
  assert.deepEqual(savedFollowups(content), ["Which pages grew?"]);
  assert.equal(savedFollowups([{ type: "text" }]), undefined);
  const sent = cleanHistory([{ role: "user", content: "How are we doing?" }, { role: "assistant", content }, { role: "user", content: "Which pages grew?" }]);
  assert.doesNotMatch(JSON.stringify(sent), new RegExp(FOLLOWUPS_BLOCK));
  assert.match(JSON.stringify(sent), /Your traffic grew/);
});
