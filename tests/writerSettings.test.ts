import assert from "node:assert/strict";
import { test } from "node:test";
import { HOUSE_RULES, rulesText } from "../src/lib/houseRules.ts";
import { activeRules, claimMethod, cleanSettings, EMPTY_SETTINGS, knowledgeBlock, MAX_CUSTOM, MAX_KNOWLEDGE_CHARS, polishSystem, settingsCounts, styleSystem, WRITING_SKILLS } from "../src/lib/writerSettings.ts";
import { CLAIM_METHOD, STYLE_SYSTEM } from "../src/lib/writerStyle.ts";
import { POLISH_SYSTEM } from "../src/lib/writerPolish.ts";

const ID = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

test("writer settings: a broken row comes back as the defaults", () => {
  assert.deepEqual(cleanSettings(null), EMPTY_SETTINGS);
  assert.deepEqual(cleanSettings("nope"), EMPTY_SETTINGS);
  assert.deepEqual(cleanSettings({ rulesOff: "dashes", skills: [], custom: {} }), EMPTY_SETTINGS);
});

test("writer settings: unknown ids drop and the facts rule stays on", () => {
  const s = cleanSettings({ rulesOff: ["dashes", "facts", "made-up", 4], skills: { humanizer: false, nope: true, copyEdit: "yes" }, knowledgeOff: [ID(1), "x"] });
  assert.deepEqual(s.rulesOff, ["dashes"]);
  assert.deepEqual(s.skills, { humanizer: false });
  assert.deepEqual(s.knowledgeOff, [ID(1)]);
  assert.ok(activeRules(s).some((r) => r.id === "facts"));
  assert.ok(!activeRules(s).some((r) => r.id === "dashes"));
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

test("writer settings: rules that are on reach the writer, custom ones included", () => {
  const s = cleanSettings({ rulesOff: ["lists"], custom: [{ label: "Team", prompt: "Call customers the team." }, { label: "Off", prompt: "Say hello.", on: false }] });
  const text = rulesText(activeRules(s));
  assert.match(text, /Call customers the team\./);
  assert.doesNotMatch(text, /Say hello\./);
  assert.equal(activeRules(null).length, HOUSE_RULES.length);
  assert.deepEqual(settingsCounts(s, 3), { rules: HOUSE_RULES.length - 1 + 1, skills: WRITING_SKILLS.filter((k) => k.on).length, knowledge: 3 });
});

test("writer settings: each pass reads only the skills that are on", () => {
  assert.equal(styleSystem(), STYLE_SYSTEM);
  assert.equal(polishSystem(), POLISH_SYSTEM);
  assert.equal(claimMethod(), CLAIM_METHOD);
  assert.match(STYLE_SYSTEM, /Humanize writing/);
  assert.doesNotMatch(POLISH_SYSTEM, /Copy edit/);
  const s = cleanSettings({ skills: { humanizeWriting: false, copyEdit: true }, rulesOff: ["dashes"] });
  assert.doesNotMatch(styleSystem(s), /Humanize writing/);
  assert.match(styleSystem(s), /Method 1: Humanizer/);
  assert.ok(!styleSystem(s).includes(HOUSE_RULES.find((r) => r.id === "dashes")!.rule));
  assert.ok([styleSystem(s), polishSystem(s)].some((t) => /Copy edit/.test(t)));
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
