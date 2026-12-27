import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanSettings, EMPTY_SETTINGS, knowledgeBlock, MAX_CUSTOM, MAX_KNOWLEDGE_CHARS, ownRulesText } from "../src/lib/writerSettings.ts";

const ID = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

test("writer settings: a broken row comes back as the defaults", () => {
  assert.deepEqual(cleanSettings(null), EMPTY_SETTINGS);
  assert.deepEqual(cleanSettings("nope"), EMPTY_SETTINGS);
  assert.deepEqual(cleanSettings({ knowledgeOff: "x", custom: {} }), EMPTY_SETTINGS);
});

test("writer settings: custom rules are trimmed, capped and need a rule", () => {
  const s = cleanSettings({ custom: [{ label: "  Say  team ", prompt: "  Call customers   the team. " }, { label: "empty", prompt: "  " }, ...Array.from({ length: 40 }, (_, i) => ({ prompt: `Rule ${i}`, on: i % 2 === 0 }))] });
  assert.equal(s.custom.length, MAX_CUSTOM);
  assert.equal(s.custom[0].label, "Say team");
  assert.equal(s.custom[0].prompt, "Call customers the team.");
  assert.equal(s.custom[0].on, true);
  assert.equal(s.custom[2].on, false);
  assert.equal(new Set(s.custom.map((r) => r.id)).size, s.custom.length);
});

test("writer settings: old switches drop, and only the team's rules that are on reach the writer", () => {
  const s = cleanSettings({ rulesOff: ["dashes"], skills: { humanizer: false }, samples: false, knowledgeOff: [ID(1), "x"], custom: [{ label: "Team", prompt: "Call customers the team." }, { label: "Off", prompt: "Say hello.", on: false }] });
  assert.deepEqual(Object.keys(s), ["custom", "knowledgeOff"]);
  assert.deepEqual(s.knowledgeOff, [ID(1)]);
  assert.equal(ownRulesText(s), "The team asks for this in every article:\n- Call customers the team.");
  assert.equal(ownRulesText(null), "");
});

test("writer settings: Knowledge skips pages that are off and stays under the cap", () => {
  const pages = [
    { id: ID(1), name: "Pricing", content: "Plans start at a free tier." },
    { id: ID(2), name: "Secret", content: "Do not read me." },
    { id: ID(3), name: "Big", content: "x".repeat(MAX_KNOWLEDGE_CHARS * 2) },
    { id: ID(4), name: "Late", content: "Never reached." },
  ];
  const block = knowledgeBlock(pages, cleanSettings({ knowledgeOff: [ID(2)] }));
  assert.match(block, /## Pricing/);
  assert.doesNotMatch(block, /Do not read me/);
  assert.doesNotMatch(block, /Never reached/);
  assert.match(block, /never as a source to cite/);
  assert.ok(block.length < MAX_KNOWLEDGE_CHARS + 400);
  assert.equal(knowledgeBlock([]), "");
});
