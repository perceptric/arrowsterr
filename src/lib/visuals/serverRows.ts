// The database rows behind a visual agent run (visuals/server.ts): the run, its article with its brand kit and brief,
// and the images the Fly worker makes for it (writer_images rows with a run_id and version 0), read the way the
// runtime and the tools use them.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RunRow, WorkerRow } from "../agent/types";
import { loadBrandContext } from "../brandContext";
import type { BrandKit } from "../brandKit";
import type { PmNode } from "../docHtml";
import type { WriterBrief } from "../writerBrief";
import { imagePath } from "../writerImages";
import { BUCKET } from "../writerImagesServer";
import type { MapExtra } from "./parts";
import { shotExt } from "./shots";
import type { RowMeta } from "./tools";

/** A run's image rows use version 0: the column is not null, and only a draft's rows count versions. */
const RUN_VERSION = 0;
/** The featured image is n 0, as in a draft. The run's screenshots and drawings follow from 1. */
export const FEATURED_N = 0;
/** Postgres' unique_violation: agent_runs_one_running_idx turned away a second running run of the same article. */
export const UNIQUE_VIOLATION = "23505";
// Errors from here can reach an MCP client, so they never name the app.
const SETUP_PENDING = "Visuals are still being set up. Try again in a few minutes.";

// Names a table or column of 108_visual_agent.sql in a database error: matches 'relation "public.agent_runs" does
// not exist' and 'column writer_images.run_id does not exist'; not 'permission denied for table docs'.
// https://regex101.com/?flavor=javascript&regex=agent_runs%7Cpage_shots%7Crun_id&testString=relation%20%22public.agent_runs%22%20does%20not%20exist%0Acolumn%20writer_images.run_id%20does%20not%20exist%0Apermission%20denied%20for%20table%20docs
const NEW_TABLES = /agent_runs|page_shots|run_id/;

export const must = <T>(r: { data: T; error: { message: string } | null }) => {
  if (r.error) throw new Error(r.error.message + (NEW_TABLES.test(r.error.message) ? ` ${SETUP_PENDING}` : ""));
  return r.data;
};
export const stamp = () => new Date().toISOString();

/**
 * A run with what the server needs beside the runtime's fields: its workspace and its article, and the draft when
 * Write draft started it (Autopilot's publish waits for the run to end).
 */
export type VisualRun = RunRow & { workspace_id: string; doc_id: string; draft_id: string | null };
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
export type RunResult = { placed: number; unplaced: number; notes: number; summary: string };
export type ImageState = { status: WorkerRow["status"]; public_url: string | null };
export type ShotRow = { path: string | null; width: number | null; height: number | null; page_title: string | null; final_url: string | null; focus_found: boolean | null; taken_at: string };

const RUN_COLS = "id, workspace_id, doc_id, draft_id, status, messages, waiting_on, waiting_since, state, turns, cost_usd, errors, created_at";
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

/** The article's running run of this kind, or null. */
export const openRun = async (db: SupabaseClient, docId: string, kind: string) =>
  must(await db.from("agent_runs").select("id, updated_at, draft_id").eq("doc_id", docId).eq("kind", kind).eq("status", "running").limit(1).maybeSingle()) as { id: string; updated_at: string | null; draft_id: string | null } | null;

/** Closes a run that is still running. A run already closed is left as it is. */
export async function closeRun(db: SupabaseClient, id: string, status: "done" | "failed", result: RunResult) {
  must(await db.from("agent_runs").update({ status, result, updated_at: stamp() }).eq("id", id).eq("status", "running"));
}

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

/**
 * A cached screenshot copied into the run's own folder, with a done row at the run's next n: the shared file is taken
 * again when it gets old or its focus was missing, and that must never change a picture already in an article.
 * Null when the copy fails; the shot is then taken again.
 */
export async function copyShot(db: SupabaseClient, run: { id: string; workspace_id: string }, hit: ShotRow & { path: string }, image: Record<string, unknown>): Promise<{ id: string; src: string } | null> {
  const ext = shotExt(hit.path);
  if (!ext) return null;
  const n = await nextN(db, run.id);
  const path = imagePath(run.workspace_id, run.id, RUN_VERSION, n, ext);
  const copied = await db.storage.from(BUCKET).copy(hit.path, path);
  if (copied.error) return null;
  const src = db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  const { width, height, page_title, final_url, focus_found } = hit;
  const id = await addImageRow(db, run, { ...image, status: "done", path, public_url: src, width, height, page_title, final_url, focus_found }, n);
  return { id, src };
}

/** The brand kit of the article's site, for the run's drawings and frames; null when the site has no brand. */
export async function kitOf(db: SupabaseClient, siteId: string): Promise<BrandKit | null> {
  const site = must(await db.from("sites").select("brand_id").eq("id", siteId).maybeSingle()) as { brand_id: string | null } | null;
  return site?.brand_id ? (await loadBrandContext(db, site.brand_id)).kit : null;
}

/** The keyword, intent and featured examples of the article's brief, when it was written from one. */
export async function mapExtra(db: SupabaseClient, doc: DocRow): Promise<MapExtra> {
  if (!doc.calendar_item_id) return {};
  const { data } = await db.from("writer_briefs").select("keyword, brief").eq("item_id", doc.calendar_item_id).limit(1).maybeSingle();
  const row = data as { keyword: string | null; brief: Partial<WriterBrief> | null } | null;
  return { keyword: row?.keyword || undefined, intent: row?.brief?.searchIntent || undefined, examples: (row?.brief?.examples ?? []).map(({ name, url }) => ({ name, url })) };
}
