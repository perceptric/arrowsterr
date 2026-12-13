// The skill a visual run follows (src/lib/skills/load.ts): the workspace's own copy when it has one, else the System
// skill. Personal copies never run in jobs. The system prompt adds the house rules.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { fakeDb } from "./fakeDb.ts";

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { workspaceSkill, skillSystem } = await import("../src/lib/skills/load.ts");
const { MAIN } = await import("../src/lib/skills/format.ts");
const { rulesText } = await import("../src/lib/houseRules.ts");

const copyWithName = (name: string) => `---\nname: ${name}\ndescription: Our copy. Use it when asked.\nspeed: deep\nresult: Visuals\ntools: read_part, finish\n---\n# Our visuals\n\nOur steps.`;
const row = (id: string, scope: string, name: string, owner?: string) => ({ id, workspace_id: "w", scope, owner_id: owner ?? "u", builtin: null, files: { [MAIN]: copyWithName(name) } });

test("workspaceSkill prefers the workspace's copy", async () => {
  const db = fakeDb({ ask_skills: [row("a", "workspace", "visual-planning")] });
  const s = await workspaceSkill(db as never, "w", "visual-planning");
  assert.equal(s!.key, "a");
  assert.equal(s!.scope, "workspace");
});

test("workspaceSkill ignores personal copies and falls back to System", async () => {
  const db = fakeDb({ ask_skills: [row("p", "personal", "visual-planning")] });
  const s = await workspaceSkill(db as never, "w", "visual-planning");
  assert.equal(s!.scope, "system");
  assert.equal(s!.slug, "visual-planning");
});

test("workspaceSkill ignores another workspace's copy", async () => {
  const db = fakeDb({ ask_skills: [{ ...row("x", "workspace", "visual-planning"), workspace_id: "other" }] });
  assert.equal((await workspaceSkill(db as never, "w", "visual-planning"))!.scope, "system");
});

test("workspaceSkill returns null for an unknown name", async () => {
  assert.equal(await workspaceSkill(fakeDb() as never, "w", "no-such-skill"), null);
});

test("skillSystem is the skill's text plus the house rules", async () => {
  const s = (await workspaceSkill(fakeDb() as never, "w", "visual-planning"))!;
  const text = skillSystem(s);
  assert.ok(text.includes("<skill>"));
  assert.ok(text.includes("| The part... | Kind |"));
  assert.ok(text.endsWith(rulesText()));
});
