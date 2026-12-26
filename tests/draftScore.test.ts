// The draft score (src/lib/draftScore.ts): length against the brief's target, the brief's sections and terms, house
// style, links and headings, each with a fix in plain words.
import assert from "node:assert/strict";
import { test } from "node:test";
import { markdownToDoc } from "../src/lib/draftConvert.ts";
import { lintSections, scoreDraft } from "../src/lib/draftScore.ts";

const sentence = "Our team reviews each tool with real customer accounts and checks the price page every month for changes.";
const paras = (n: number) => Array.from({ length: n }, () => `${sentence} ${sentence}`).join("\n\n");
const brief = {
  wordTarget: 400,
  outline: [
    { h2: "How we picked the tools", points: [], h3: [], sources: [] },
    { h2: "Pricing compared", points: [], h3: [], sources: [] },
    { h2: "Which CRM fits a startup", points: [], h3: [], sources: [] },
  ],
  entities: ["HubSpot", "Pipedrive", "Salesforce"],
};

test("a draft that covers the brief, uses its terms, links and follows the house style scores full marks", () => {
  const md = `# Best CRM for startups\n\n${paras(2)} See [our method](https://acme.com/method) for details on HubSpot, Pipedrive and Salesforce.\n\n## How we picked the tools\n\n${paras(3)}\n\n## Pricing compared\n\n${paras(3)}\n\n## Which CRM fits a startup\n\n${paras(3)}`;
  const r = scoreDraft(markdownToDoc(md).content, brief);
  assert.deepEqual(r.sections, { covered: brief.outline.map((o) => o.h2), missing: [] });
  assert.deepEqual(r.entities, { used: ["HubSpot", "Pipedrive", "Salesforce"], missing: [] });
  assert.equal(r.links, 1);
  assert.equal(r.target, 400);
  assert.ok(r.words >= 400, `${r.words} words`);
  assert.deepEqual(r.style, []);
  assert.equal(r.score, 100);
  assert.deepEqual(r.fixes, []);
});

test("missing sections, terms, links and length each cost points and say what to fix", () => {
  const md = `# Best CRM\n\n${paras(1)}\n\n## Pricing compared\n\n${paras(1)}`;
  const r = scoreDraft(markdownToDoc(md).content, brief);
  assert.deepEqual(r.sections?.missing, ["How we picked the tools", "Which CRM fits a startup"]);
  assert.deepEqual(r.entities?.missing, ["HubSpot", "Pipedrive", "Salesforce"]);
  assert.equal(r.links, 0);
  assert.ok(r.score <= 100 - 25 - 20 - 15 - 5, `score ${r.score}`);
  assert.ok(r.fixes.some((f) => /Write more/.test(f)));
  assert.ok(r.fixes.some((f) => /How we picked the tools/.test(f)));
  assert.ok(r.fixes.some((f) => /HubSpot/.test(f)));
  assert.ok(r.fixes.some((f) => /Link to your sources/.test(f)));
});

test("house style problems come back with their section and the words that tripped them", () => {
  const md = `# Title\n\n${paras(1)}\n\n## Setup\n\nThis tool is a game-changer for every team that wants to grow — and fast.`;
  const r = scoreDraft(markdownToDoc(md).content, null);
  assert.ok(r.style.length > 0);
  assert.ok(r.style.every((s) => s.section === "Setup"));
  assert.ok(r.style.some((s) => /game-changer/.test(s.text)));
  assert.ok(r.fixes.some((f) => /house style/.test(f)));
  assert.equal(r.sections, null);
  assert.equal(r.entities, null);
});

test("with no brief, a short draft with no headings is told to grow and add H2s", () => {
  const r = scoreDraft(markdownToDoc(paras(1)).content, null);
  assert.ok(r.fixes.some((f) => /short/.test(f)));
  assert.ok(r.fixes.some((f) => /H2/.test(f)));
  assert.ok(r.score < 80);
});

test("lintSections reads the intro, one section per H2 with H3s inside it, lists, quotes and tables", () => {
  const md = "Intro.\n\n## One\n\n### Sub\n\nText.\n\n- a\n- b\n\n> quote\n\n## Questions\n\n| x | y |\n|---|---|\n| 1 | 2 |";
  const s = lintSections(markdownToDoc(md).content);
  assert.deepEqual(s.map((x) => [x.key, x.h2, x.blocks.map((b) => b.type)]), [
    ["intro", "", ["p"]],
    ["s1", "One", ["p", "ul", "quote"]],
    ["faq", "Questions", ["table"]],
  ]);
});

test("a draft full of links loses points and hears how many to keep", () => {
  const link = (i: number) => `${sentence} Read [this page](https://site${i}.com/a).`;
  const md = `# T\n\n## One\n\n${Array.from({ length: 30 }, (_, i) => link(i)).join("\n\n")}`;
  const r = scoreDraft(markdownToDoc(md).content, null);
  assert.equal(r.links, 30);
  assert.ok(r.fixes.some((f) => /Take out links: it has 30/.test(f)));
});
