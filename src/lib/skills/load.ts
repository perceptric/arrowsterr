// The skill a job follows: the workspace's own copy when it has one, else the System skill. Personal skills belong to a
// person's chats and never run in jobs.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { rulesText } from "../houseRules.ts";
import { MAIN, parseSkill, skillFromRow, skillText, type Skill } from "./format.ts";
import { SYSTEM_SKILLS } from "./system.ts";

/** The workspace's copy of the skill named `name`, else the System skill with that name, else null. */
export async function workspaceSkill(db: SupabaseClient, ws: string, name: string): Promise<Skill | null> {
  const { data, error } = await db.from("ask_skills").select("id, scope, files, owner_id, updated_at").eq("workspace_id", ws).eq("scope", "workspace").is("builtin", null).order("created_at");
  if (error) console.error("workspaceSkill: could not read ask_skills", error.message);
  const rows = error ? [] : ((data ?? []) as { id: string; scope: "workspace"; files: unknown; owner_id: string; updated_at: string }[]);
  const own = rows.map(skillFromRow).find((s) => s.files[MAIN] && parseSkill(s.files[MAIN]).head.name === name);
  return own ?? SYSTEM_SKILLS.find((s) => s.slug === name) ?? null;
}

/** The system prompt for a run: the skill's text, then the house rules. */
export const skillSystem = (skill: Skill): string => `${skillText(skill)}\n\n${rulesText()}`;
