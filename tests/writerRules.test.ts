import assert from "node:assert/strict";
import test from "node:test";
import { HEADING_STYLE, HOUSE_RULES, lintDraft, rulesText } from "../src/lib/houseRules.ts";
import { listicleRules } from "../src/lib/listicle.ts";
import { WRITING } from "../src/lib/skills/defs/writing.ts";
import { briefPrompt, type WriterBrief } from "../src/lib/writerBrief.ts";
import { checkPrompt, planSections, sectionPrompt, type Section } from "../src/lib/writerDraft.ts";
import { RULE_GROUPS } from "../src/lib/writerSettings.ts";
import { fixPrompt, reviewPrompt } from "../src/lib/writerStyle.ts";

// The article rules in CLAUDE.md (warm voice, plain headings, interesting to read, list posts), as the writer gets them.

const p = (text: string) => ({ type: "p" as const, text, items: [], rows: [] });
const h3 = (text: string) => ({ type: "h3" as const, text, items: [], rows: [] });
const entry = (i: number, name: string, ...text: string[]): Section => ({ key: `h2-${i}`, h2: `${i + 1}. ${name}: Best for small teams`, blocks: [h3("Overview"), ...text.map(p)] });
const openers = (sections: Section[], names: string[]) => lintDraft(sections, names.map((name) => ({ name }))).filter((f) => f.rule === "opener");

test("an entry may open with a scene, as long as it soon says what the tool is", () => {
  const scene = "A customer writes in on Friday evening and nobody is at the desk until Monday morning.";
  assert.deepEqual(openers([entry(0, "Zendesk", `${scene} Zendesk is a help desk software company that answers those messages for you.`)], ["Zendesk"]), []);
  assert.deepEqual(openers([entry(0, "Zendesk", scene, "Zendesk is a help desk software company that answers those messages for you.")], ["Zendesk"]), []);
  assert.equal(openers([entry(0, "Zendesk", scene)], ["Zendesk"]).length, 1, "it never says what Zendesk is");
});

test("a list where every entry opens 'X is a ...' is flagged after the first", () => {
  const names = ["Zendesk", "Gorgias", "Front"];
  const same = names.map((n, i) => entry(i, n, `${n} is a help desk software company that answers customer messages for you.`));
  assert.deepEqual(openers(same, names).map((f) => f.id), ["1.1.0", "2.1.0"]);
  assert.deepEqual(openers(same.slice(0, 2), names.slice(0, 2)), [], "two examples side by side are fine");
});

test("no pass asks for the old one-shape opener", () => {
  const e = [{ name: "Zendesk", opener: "Zendesk is a help desk." }];
  const s = entry(0, "Zendesk", "Text.");
  for (const t of [rulesText(), reviewPrompt([], [], { sample: "", examples: e }), fixPrompt(s, [], { sample: "", opener: e[0].opener })]) assert.doesNotMatch(t, /first sentence (says|starts|of an example)|must open with what it is/);
});

test("the voice and interest rules are house rules a team can see and turn off", () => {
  for (const id of ["warm", "interest"]) {
    assert.ok(HOUSE_RULES.some((r) => r.id === id), id);
    assert.ok(RULE_GROUPS.some((g) => g.rules.includes(id)), `${id} shows in Settings`);
  }
  assert.deepEqual(RULE_GROUPS.flatMap((g) => g.rules).sort(), HOUSE_RULES.map((r) => r.id).sort());
});

const ctx = { brand: { name: "Acme", domain: "acme.com" }, voice: null, kit: null, guidelines: null, sitemap: [] };
const brief = { h1: "T", wordTarget: 1200, outline: [{ h2: "Lead capture best practices", points: ["Short forms"], h3: [], sources: [] }], faqs: [], internalLinks: [], cta: { text: "", where: "" }, modules: [], images: [] } as unknown as WriterBrief;

test("headings are plain labels with a few questions, in the outline and in Zippie's Subheadings skill", () => {
  const b = briefPrompt({ keyword: "lead capture", notes: "", note: null }, ctx, 5);
  assert.ok(b.includes(HEADING_STYLE));
  assert.doesNotMatch(b, /a question stays a question/);
  assert.match(JSON.stringify(WRITING.find((d) => d.slug === "subheadings")), /1 to 4/);
  assert.doesNotMatch(listicleRules("seo agency", 2026, "Acme"), /each an H3 written as the question/);
});

test("a made-up example reader is allowed when it's labeled, and the fact check leaves it in", () => {
  const plan = planSections(brief);
  assert.match(sectionPrompt(plan, 0, brief, [], null, null), /say it's a made-up example/);
  assert.match(sectionPrompt(plan, 1, brief, [], null, null), /bring them back/);
  assert.match(checkPrompt([]), /made-up example/);
  assert.match(rulesText(), /made-up example/);
});

test("the writer never claims a test nobody ran", () => {
  assert.match(sectionPrompt(planSections(brief), 1, brief, [], null, null), /Never write "we tested"/);
});
