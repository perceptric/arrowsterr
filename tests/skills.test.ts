// Zippie's system skills (docs/zippie-skills-plan.md, section 3): 100 skills in 9 groups, each a valid SKILL.md that names
// only tools Zippie has, says when to use it, and passes the same checks a person's own skill must pass to save.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG_MAX, chatSkill, filesProblems, MAIN, matchSkills, parseSkill, skillCatalog, skillFromRow, pickSkillResult } from "../src/lib/skills/format.ts";
import { AGENT_TOOLS, GROUPS, SKILL_TOOLS, SYSTEM_SKILLS } from "../src/lib/skills/system.ts";
import { readFileSync } from "node:fs";

test("100 system skills in 9 groups, with unique slugs", () => {
  assert.equal(SYSTEM_SKILLS.length, 100);
  assert.equal(new Set(SYSTEM_SKILLS.map((s) => s.slug)).size, 100);
  const count = (g: string) => SYSTEM_SKILLS.filter((s) => s.group === g).length;
  assert.deepEqual(Object.fromEntries(GROUPS.map((g) => [g.key, count(g.key)])), { tech: 12, links: 6, page: 9, ai: 5, research: 4, writing: 26, style: 18, formats: 18, helpers: 2 });
});

test("every system skill is a valid SKILL.md that says when to use it", () => {
  for (const s of SYSTEM_SKILLS) {
    assert.deepEqual(filesProblems(s.files), [], s.slug);
    const { head, title } = parseSkill(s.files[MAIN]);
    assert.equal(head.name, s.slug);
    assert.equal(title, s.title);
    assert.match(s.description, /Use it /, s.slug);
    assert.ok(s.description.length <= 1000, s.slug);
    assert.ok(/## Steps/.test(s.files[MAIN]) && /## Output/.test(s.files[MAIN]), s.slug);
  }
});

test("system skills name only tools Zippie has, and a job's skill only its job's tools", () => {
  // Zippie's tools are the read-only MCP tools, the Content Plan tools and the local ones in ask.ts, zippieTools.ts and zippieWriter.ts.
  const read = (files: string[]) => files.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).join("\n");
  const zippie = read(["src/lib/mcp/tools.ts", "src/lib/ask.ts", "src/lib/zippieTools.ts", "src/lib/zippieWriter.ts"]);
  const agent = read(["src/lib/visuals/tools.ts"]);
  for (const t of SKILL_TOOLS) assert.ok(zippie.includes(`name: "${t}"`), `${t} is not one of Zippie's tools`);
  for (const t of AGENT_TOOLS) assert.ok(agent.includes(`"${t}"`), `${t} is not one of the visual agent's tools`);
  for (const s of SYSTEM_SKILLS) {
    const allowed: readonly string[] = chatSkill(s) || !s.ready ? SKILL_TOOLS : AGENT_TOOLS;
    for (const t of s.tools) assert.ok(allowed.includes(t), `${s.slug} names ${t}`);
  }
});

test("the skill builder never offers the visual agent's tools", () => {
  const agentOnly = AGENT_TOOLS.filter((t) => (SKILL_TOOLS as readonly string[]).includes(t));
  assert.deepEqual(agentOnly, []);
  const builder = Object.values(SYSTEM_SKILLS.find((s) => s.slug === "create-a-skill")!.files).join("\n");
  const rule = builder.split("\n").find((l) => l.includes("Name only these tools:")) ?? "";
  assert.ok(rule.includes("read_draft"));
  for (const t of ["read_part", "find_pages", "screenshot", "draw", "place", "remove", "note"]) assert.ok(!rule.split(/[ ,.]+/).includes(t), t);
});

test("visual-planning is the visual agent's, so Zippie never lists or loads it, nor a workspace copy of it", () => {
  const copy = skillFromRow({ id: "22222222-2222-2222-2222-222222222222", scope: "workspace", files: { [MAIN]: "---\nname: visual-planning\ndescription: Our visuals. Use it when we add visuals.\n---\n# Visual planning\n\n## Steps\n1. Read the map.\n\n## Output\n- Visuals." } });
  const list = [copy, ...SYSTEM_SKILLS];
  const system = SYSTEM_SKILLS.find((s) => s.slug === "visual-planning")!;
  assert.equal(chatSkill(system), false);
  assert.equal(chatSkill(copy), false);
  assert.ok(!skillCatalog(list).includes("visual-planning"));
  assert.ok(!skillCatalog(list).includes("Visual planning"));
  assert.equal(pickSkillResult(list, system.key).ok, false);
  assert.equal(pickSkillResult(list, copy.key).ok, false);
  const page = ["src/components/zippie/Composer.tsx", "src/components/zippie/SkillsPage.tsx", "src/lib/ask.ts"].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8"));
  page.forEach((src) => assert.ok(src.includes("chatSkill"), "the / menu, the Use buttons and a picked skill go by chatSkill"));
});

test("visual-planning is a System skill with the agent's tools", () => {
  const s = SYSTEM_SKILLS.find((x) => x.slug === "visual-planning")!;
  assert.ok(s);
  assert.equal(s.group, "writing");
  assert.equal(s.speed, "deep");
  assert.equal(s.result, "Visuals in the article");
  assert.deepEqual(parseSkill(s.files[MAIN]).head.tools, ["read_part", "find_pages", "screenshot", "draw", "place", "remove", "note", "finish"]);
});

test("visual-planning carries the spec's steps, table and skip list", () => {
  const spec = readFileSync(new URL("../docs/draft-visuals-design.md", import.meta.url), "utf8");
  const sec = spec.slice(spec.indexOf("## 9. The skill"), spec.indexOf("## 10."));
  const text = Object.values(SYSTEM_SKILLS.find((x) => x.slug === "visual-planning")!.files).join("\n");
  const lines = sec.split("\n").filter((l) => /^\d\. |^\| |^- |^Skip:$/.test(l));
  assert.ok(lines.length >= 20);
  for (const l of lines) assert.ok(text.includes(l.replace(/^\d\. /, "")), l);
});

test("visual-planning gives every tool in a list a screenshot, and the skip list spares a tool's own part", () => {
  const files = SYSTEM_SKILLS.find((x) => x.slug === "visual-planning")!.files;
  const text = Object.values(files).join("\n");
  assert.ok(text.includes("every tool's own part gets a screenshot"));
  assert.ok(text.includes("find_pages"));
  assert.ok(text.includes("parts under 80 words, except a tool's own part in a list"));
});

test("the writing skills carry the real methods as files", () => {
  const files = (slug: string) => Object.keys(SYSTEM_SKILLS.find((s) => s.slug === slug)!.files);
  assert.ok(files("anti-ai-review").includes("anti-ai-writing.md"));
  assert.ok(files("humanize").includes("humanizer.md"));
  assert.ok(files("pattern-check").includes("writing-enforcer.md"));
  assert.ok(files("claim-check").includes("claim-boundary-checker.md"));
  assert.ok(files("proofread").includes("proofread.md"));
});

test("Zippie's catalog, use_skill and the / menu read skills the same way", () => {
  const own = skillFromRow({ id: "11111111-1111-1111-1111-111111111111", scope: "personal", files: { [MAIN]: "---\nname: monday-check\ndescription: My weekly check. Use it when I say run my Monday check.\n---\n# Monday check\n\nSteps." } });
  const list = [own, ...SYSTEM_SKILLS];
  const cat = skillCatalog(list);
  assert.match(cat, /system:page-audit \| Page audit/);
  assert.match(cat, /Monday check/);
  const ok = pickSkillResult(list, "system:anti-ai-review");
  assert.ok(ok.ok && ok.text.includes("<skill>") && ok.text.includes('<file name="anti-ai-writing.md">'));
  assert.equal(pickSkillResult(list, "system:made-up").ok, false);
  assert.equal(matchSkills(list, "new post")[0].title, "New post links");
  assert.ok(matchSkills(list, "audit").some((s) => s.slug === "page-audit"));
});

test("Zippie's list holds every system skill and at least 30 of the team's own", () => {
  const own = Array.from({ length: 30 }, (_, i) => skillFromRow({ id: `own-${i}`, scope: "workspace", files: { [MAIN]: `---\nname: own-${i}\ndescription: Ours. Use it when asked.\n---\n# Own ${i}\n\nSteps.` } }));
  const cat = skillCatalog([...own, ...SYSTEM_SKILLS]);
  for (const s of [...own, ...SYSTEM_SKILLS.filter(chatSkill)]) assert.ok(cat.includes(`- ${s.key} | `), s.key);
  assert.ok(CATALOG_MAX >= SYSTEM_SKILLS.filter(chatSkill).length + 30);
});

test("a group's name after / finds all of its skills", () => {
  const found = (q: string) => new Set(matchSkills(SYSTEM_SKILLS, q).map((s) => s.slug));
  const inGroups = (...g: string[]) => SYSTEM_SKILLS.filter((s) => g.includes(s.group)).map((s) => s.slug);
  assert.deepEqual(inGroups("writing", "style", "formats").filter((s) => !found("writing").has(s)), []);
  assert.deepEqual(inGroups("style").filter((s) => !found("style").has(s)), []);
  assert.deepEqual(inGroups("links").filter((s) => !found("internal").has(s)), []);
});

test("a skill that points to another names one that exists", () => {
  const titles = new Set(SYSTEM_SKILLS.map((s) => s.title));
  const near = SYSTEM_SKILLS.filter((s) => ["style", "formats"].includes(s.group)).flatMap((s) => [...s.files[MAIN].matchAll(/: use ([A-Z][^.]*?)( first)?\./g)].map((m) => m[1]));
  assert.ok(near.length > 15);
  assert.deepEqual(near.filter((t) => !titles.has(t)), []);
});
