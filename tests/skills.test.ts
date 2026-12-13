// Zippie's system skills (docs/zippie-skills-plan.md, section 3): 53 skills in 7 groups, each a valid SKILL.md that names
// only tools Zippie has, says when to use it, and passes the same checks a person's own skill must pass to save.
import { test } from "node:test";
import assert from "node:assert/strict";
import { filesProblems, MAIN, matchSkills, parseSkill, skillCatalog, skillFromRow, pickSkillResult } from "../src/lib/skills/format.ts";
import { GROUPS, SKILL_TOOLS, SYSTEM_SKILLS } from "../src/lib/skills/system.ts";
import { readFileSync } from "node:fs";

test("53 system skills in 7 groups, with unique slugs", () => {
  assert.equal(SYSTEM_SKILLS.length, 53);
  assert.equal(new Set(SYSTEM_SKILLS.map((s) => s.slug)).size, 53);
  const count = (g: string) => SYSTEM_SKILLS.filter((s) => s.group === g).length;
  assert.deepEqual(Object.fromEntries(GROUPS.map((g) => [g.key, count(g.key)])), { tech: 12, links: 6, page: 7, ai: 5, research: 4, writing: 17, helpers: 2 });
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

test("system skills name only tools Zippie has", () => {
  // Zippie's tools are the read-only MCP tools, the Content Plan tools and the local ones in ask.ts, zippieTools.ts and zippieWriter.ts.
  const src = ["src/lib/mcp/tools.ts", "src/lib/ask.ts", "src/lib/zippieTools.ts", "src/lib/zippieWriter.ts", "src/lib/visuals/tools.ts"].map((f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8")).join("\n");
  for (const t of SKILL_TOOLS) assert.ok(src.includes(`name: "${t}"`), `${t} is not one of Zippie's tools`);
  for (const s of SYSTEM_SKILLS) for (const t of s.tools) assert.ok((SKILL_TOOLS as readonly string[]).includes(t), `${s.slug} names ${t}`);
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

test("the writing skills carry the real methods as files", () => {
  const files = (slug: string) => Object.keys(SYSTEM_SKILLS.find((s) => s.slug === slug)!.files);
  assert.ok(files("anti-ai-review").includes("anti-ai-writing.md"));
  assert.ok(files("humanize").includes("humanizer.md") && files("humanize").includes("humanizer-2.md"));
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
