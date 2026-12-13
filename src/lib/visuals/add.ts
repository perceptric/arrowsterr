// Add visuals on its own (docs/draft-visuals-design.md, sections 3 and 11): the editor's button (api/visuals/route.ts),
// Zippie's add_visuals (zippieWriter.ts) and the MCP add_visuals tool (mcp/draftTools.ts) all start a run here. A run
// takes TASK_COST.visuals tasks, given back when no new run starts. A run that Write draft starts is part of the
// article's tasks and doesn't come through here (writerServer.ts). Each caller checks who may start one first.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { visualAgentOn } from "../aiSettings";
import { take } from "../entitlements";
import { TASK_COST } from "../plans";
import { StartError, startVisuals } from "./server";

/** Every surface shows these as they are, a partner's brand keys included, so they name nothing of ours. */
export const VISUALS_OFF = "Visuals aren't turned on for this workspace yet.";
export const START_FAILED = "Visuals couldn't start, so the tasks were given back. Try again in a few minutes.";
const OFF_STATUS = 403;
const CANT_STATUS = 409;
const FAILED_STATUS = 500;

type AddArgs = { workspaceId: string; docId: string; by?: string };
type Started = { runId: string; started: boolean };
/** The flag, the plan's tasks and the run. Tests pass fakes. */
export type AddDeps = {
  on: (workspaceId: string) => Promise<boolean>;
  take: (workspaceId: string, n: number) => Promise<{ ok: true; giveBack: () => Promise<void> } | { ok: false; response: Response }>;
  start: (p: AddArgs) => Promise<Started>;
};
/** refused is the plan's own answer (tasks used up, a read-only workspace): the route sends it, Zippie and MCP read it. */
export type AddOut = ({ ok: true } & Started) | { ok: false; status: number; error: string } | { ok: false; refused: Response };

const live = (db: SupabaseClient): AddDeps => ({
  on: (workspaceId) => visualAgentOn(db, workspaceId),
  take: (workspaceId, n) => take(workspaceId, "tasks", n, { refundIfFree: false }),
  start: (p) => startVisuals(db, p),
});

/** Starts the visual agent on an article, or finds the run already on it, for the article's workspace. */
export async function addVisuals(db: SupabaseClient, p: AddArgs, deps: AddDeps = live(db)): Promise<AddOut> {
  if (!(await deps.on(p.workspaceId))) return { ok: false, status: OFF_STATUS, error: VISUALS_OFF };
  const took = await deps.take(p.workspaceId, TASK_COST.visuals);
  if (!took.ok) return { ok: false, refused: took.response };
  try {
    const out = await deps.start(p);
    if (!out.started) await took.giveBack();
    return { ok: true, ...out };
  } catch (e) {
    await took.giveBack();
    if (e instanceof StartError) return { ok: false, status: CANT_STATUS, error: e.message };
    console.error("Add visuals: the run didn't start:", e instanceof Error ? e.message : e);
    return { ok: false, status: FAILED_STATUS, error: START_FAILED };
  }
}
