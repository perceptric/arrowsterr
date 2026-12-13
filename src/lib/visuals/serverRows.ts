// The database rows behind a visual agent run (visuals/server.ts): the run, its article, and the images the Fly worker
// makes for it (writer_images rows with a run_id and version 0), read the way the runtime and the tools use them.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RunRow, WorkerRow } from "../agent/types";
import type { PmNode } from "../docHtml";
import { NOT_READY } from "../errors";
import type { RowMeta } from "./tools";

/** A run's image rows use version 0: the column is not null, and only a draft's rows count versions. */
const RUN_VERSION = 0;
/** The featured image is n 0, as in a draft. The run's screenshots and drawings follow from 1. */
export const FEATURED_N = 0;

// Names a table or column of 108_visual_agent.sql in a database error: matches 'relation "public.agent_runs" does
// not exist' and 'column writer_images.run_id does not exist'; not 'permission denied for table docs'.
// https://regex101.com/?flavor=javascript&regex=agent_runs%7Cpage_shots%7Crun_id&testString=relation%20%22public.agent_runs%22%20does%20not%20exist%0Acolumn%20writer_images.run_id%20does%20not%20exist%0Apermission%20denied%20for%20table%20docs
const NEW_TABLES = /agent_runs|page_shots|run_id/;

export const must = <T>(r: { data: T; error: { message: string } | null }) => {
  if (r.error) throw new Error(r.error.message + (NEW_TABLES.test(r.error.message) ? ` ${NOT_READY}` : ""));
  return r.data;
};
export const stamp = () => new Date().toISOString();

/** A run with what the server needs beside the runtime's fields: its workspace and its article. */
export type VisualRun = RunRow & { workspace_id: string; doc_id: string };
export type DocRow = {
  id: string;
  workspace_id: string;
  site_id: string;
  calendar_item_id: string | null;
  title: string;
  content: PmNode | null;
  words: number;
  meta: Record<string, unknown> | null;
  updated_at: string | null;
};
export type ImageState = { status: WorkerRow["status"]; public_url: string | null };
export type ShotRow = { path: string | null; width: number | null; height: number | null; page_title: string | null; final_url: string | null; focus_found: boolean | null; taken_at: string };

const RUN_COLS = "id, workspace_id, doc_id, status, messages, waiting_on, waiting_since, state, turns, cost_usd, errors, created_at";
const DOC_COLS = "id, workspace_id, site_id, calendar_item_id, title, content, words, meta, updated_at";
const IMAGE_COLS = "id, status, public_url, error, width, height, page_title, final_url, focus_found";
const SHOT_COLS = "path, width, height, page_title, final_url, focus_found, taken_at";

type ImageRow = ImageState & { id: number | string; error: string | null; width: number | null; height: number | null; page_title: string | null; final_url: string | null; focus_found: boolean | null };

/** The run, or null when it is gone. cost_usd is a numeric column, which can come back as a string. */
export async function loadRun(db: SupabaseClient, id: string): Promise<VisualRun | null> {
  const r = must(await db.from("agent_runs").select(RUN_COLS).eq("id", id).maybeSingle()) as (Omit<VisualRun, "cost_usd"> & { cost_usd: number | string }) | null;
  return r && { ...r, cost_usd: Number(r.cost_usd) };
}

export const loadDoc = async (db: SupabaseClient, id: string) => must(await db.from("docs").select(DOC_COLS).eq("id", id).maybeSingle()) as DocRow | null;

export const runStatus = async (db: SupabaseClient, id: string) =>
  ((must(await db.from("agent_runs").select("status").eq("id", id).maybeSingle()) as { status: RunRow["status"] } | null)?.status ?? null);

/** A worker row as the runtime reads it. meta holds what the tools read back from a done row (RowMeta). */
function workerRow(r: ImageRow): WorkerRow {
  const meta: RowMeta = { width: r.width ?? undefined, height: r.height ?? undefined, title: r.page_title ?? undefined, finalUrl: r.final_url ?? undefined, focusFound: r.focus_found ?? undefined };
  return { id: String(r.id), status: r.status, public_url: r.public_url, error: r.error, meta };
}

/** The run's image rows with these ids. */
export async function workerRows(db: SupabaseClient, runId: string, ids: string[]): Promise<WorkerRow[]> {
  if (!ids.length) return [];
  const rows = must(await db.from("writer_images").select(IMAGE_COLS).eq("run_id", runId).in("id", ids)) as ImageRow[] | null;
  return (rows ?? []).map(workerRow);
}

async function nextN(db: SupabaseClient, runId: string): Promise<number> {
  const top = must(await db.from("writer_images").select("n").eq("run_id", runId).order("n", { ascending: false }).limit(1).maybeSingle()) as { n: number } | null;
  return (top?.n ?? FEATURED_N) + 1;
}

/** Queues an image of the run for the worker, at n (the featured image) or the run's next n. Returns the row's id. */
export async function addImageRow(db: SupabaseClient, run: { id: string; workspace_id: string }, image: Record<string, unknown>, n?: number): Promise<string> {
  const at = n ?? (await nextN(db, run.id));
  const row = { workspace_id: run.workspace_id, run_id: run.id, draft_id: null, version: RUN_VERSION, n: at, status: "queued", ...image };
  const made = must(await db.from("writer_images").insert(row).select("id").single()) as { id: number | string };
  return String(made.id);
}

/** The run's featured image row, or null when the article had its own. */
export const featuredRow = async (db: SupabaseClient, runId: string) =>
  must(await db.from("writer_images").select("status, public_url").eq("run_id", runId).eq("n", FEATURED_N).maybeSingle()) as ImageState | null;

/** A cached screenshot of a page and focus (shots.ts shotKey), or null. */
export const cachedShot = async (db: SupabaseClient, key: string) => must(await db.from("page_shots").select(SHOT_COLS).eq("key", key).maybeSingle()) as ShotRow | null;
