// Reads and writes for the Content plan (supabase/109_content_projects.sql). Every change to a piece names the rev it
// read: when someone else saved first, no row matches and the screen asks to reload.

import type { SupabaseClient } from "@supabase/supabase-js";
import { asPlanItem, type Activity, type PlanItem } from "./contentPlan";
import { CAL_COLS, type CalendarItem } from "./db";
import { OUTLINE_PARTS, type DraftParts } from "./planView";

const PLAN_COLS =
  "task_status, assignee_id, assigned_zippie, reviewer_id, start_date, priority, labels, waits_on, rank, blocked_note, approved_at, approved_by, rev, task_at, cover, published_at, extra";
const CLUSTER_COLS = "cluster_id, cluster_role, score, level";

function fail(error: { message: string } | null) {
  if (error) throw new Error(error.message);
}

/** True when the error says 109 hasn't run yet: a missing column or table. */
const missing = (error: { message: string; code?: string } | null) => Boolean(error && (error.code === "42703" || error.code === "42P01" || error.code === "PGRST205"));

/** Every piece on the site, with its task fields. `ready` is false before 109 has run (no task fields yet). */
export async function listPlan(sb: SupabaseClient, siteId: string): Promise<{ items: PlanItem[]; ready: boolean }> {
  const full = await sb.from("calendar_items").select(`${CAL_COLS}, ${CLUSTER_COLS}, ${PLAN_COLS}`).eq("site_id", siteId).order("created_at");
  if (!full.error) return { items: ((full.data ?? []) as unknown as PlanItem[]).map(asPlanItem), ready: true };
  if (!missing(full.error)) fail(full.error);
  const old = await sb.from("calendar_items").select(CAL_COLS).eq("site_id", siteId).order("created_at");
  fail(old.error);
  return { items: ((old.data ?? []) as unknown as CalendarItem[]).map(asPlanItem), ready: false };
}

export type PlanCluster = { id: string; name: string; pillar: string | null; owner_id: string | null; launch_on: string | null; brief: string | null };

export async function listPlanClusters(sb: SupabaseClient, siteId: string): Promise<PlanCluster[]> {
  const full = await sb.from("content_clusters").select("id, name, pillar, owner_id, launch_on, brief").eq("site_id", siteId).is("archived_at", null).order("position");
  if (!full.error) return (full.data ?? []) as PlanCluster[];
  const old = await sb.from("content_clusters").select("id, name, pillar").eq("site_id", siteId).is("archived_at", null).order("position");
  if (old.error) return [];
  return ((old.data ?? []) as Pick<PlanCluster, "id" | "name" | "pillar">[]).map((c) => ({ ...c, owner_id: null, launch_on: null, brief: null }));
}

/** Each piece's featured image, by piece id, without the articles themselves. */
export async function listCovers(sb: SupabaseClient, siteId: string): Promise<Map<string, string>> {
  const res = await sb.from("docs").select("calendar_item_id, image:meta->>image").eq("site_id", siteId).not("calendar_item_id", "is", null).not("meta->>image", "is", null);
  fail(res.error);
  const rows = (res.data ?? []) as unknown as { calendar_item_id: string; image: string }[];
  return new Map(rows.filter((r) => r.image).map((r) => [r.calendar_item_id, r.image]));
}

/** Ids in one read, so its address stays short enough for the database's API. */
const ID_BATCH = 100;
/** Read many ids a batch at a time. */
export const inBatches = <T>(ids: string[], read: (batch: string[]) => Promise<T>): Promise<T[]> =>
  Promise.all(Array.from({ length: Math.ceil(ids.length / ID_BATCH) }, (_, n) => read(ids.slice(n * ID_BATCH, (n + 1) * ID_BATCH))));

/** Every article opens with an intro, which the outline doesn't list. */
const INTRO = 1;
const eachPart = (column: (i: number) => string, count: number) => Array.from({ length: count }, (_, i) => column(i)).join(", ");
const filled = (row: Record<string, unknown>, prefix: string, count: number) => Array.from({ length: count }, (_, i) => row[`${prefix}${i}`]).filter((x) => x !== null && x !== undefined).length;

/** How far each unfinished draft on the site is, by piece id. It reads section keys and headings, never the text. */
export async function listParts(sb: SupabaseClient, siteId: string): Promise<Map<string, DraftParts>> {
  const sections = OUTLINE_PARTS + INTRO + 1; // the FAQ comes last
  const drafts = await sb
    .from("writer_drafts")
    .select(`item_id, brief_id, ${eachPart((i) => `s${i}:sections->${i}->>key`, sections)}`)
    .eq("site_id", siteId)
    .neq("status", "ready");
  fail(drafts.error);
  const rows = (drafts.data ?? []) as unknown as ({ item_id: string; brief_id: string } & Record<string, unknown>)[];
  if (!rows.length) return new Map();
  const headings = `id, faq:brief->faqs->0->>question, ${eachPart((i) => `h${i}:brief->outline->${i}->>h2`, OUTLINE_PARTS)}`;
  const briefs = await inBatches(rows.map((r) => r.brief_id), async (ids) => {
    const res = await sb.from("writer_briefs").select(headings).in("id", ids);
    fail(res.error);
    return (res.data ?? []) as unknown as ({ id: string; faq: string | null } & Record<string, unknown>)[];
  });
  const totals = new Map(briefs.flat().map((b) => [b.id, INTRO + filled(b, "h", OUTLINE_PARTS) + Number(b.faq !== null)]));
  return new Map(rows.map((r) => [r.item_id, { total: totals.get(r.brief_id) ?? 0, done: filled(r, "s", sections) }]));
}

export type PieceChange = Partial<
  Pick<PlanItem, "task_status" | "assignee_id" | "assigned_zippie" | "reviewer_id" | "start_date" | "due_date" | "priority" | "labels" | "waits_on" | "rank" | "blocked_note" | "approved_at" | "approved_by" | "cluster_id" | "keyword" | "notes" | "cover" | "status" | "url" | "current_url" | "stage" | "secondary" | "extra">
>;

export class StaleError extends Error {
  constructor() {
    super("Someone changed this piece. Reload to see their change.");
  }
}

/** Save a change to one piece, only if nobody saved it since `rev`. Returns the saved row. */
export async function savePiece(sb: SupabaseClient, item: Pick<PlanItem, "id" | "rev">, change: PieceChange): Promise<PlanItem> {
  const res = await sb.from("calendar_items").update(change).eq("id", item.id).eq("rev", item.rev).select(`${CAL_COLS}, ${CLUSTER_COLS}, ${PLAN_COLS}`);
  fail(res.error);
  const row = (res.data ?? [])[0] as unknown as PlanItem | undefined;
  if (!row) throw new StaleError();
  return asPlanItem(row);
}

export async function saveCluster(sb: SupabaseClient, id: string, change: Partial<Pick<PlanCluster, "owner_id" | "launch_on" | "brief" | "name">>) {
  fail((await sb.from("content_clusters").update(change).eq("id", id)).error);
}

// ─────────────── comments and history ───────────────

export type Comment = { id: string; item_id: string; author_id: string | null; by_zippie: boolean; body: string; created_at: string };

export async function listComments(sb: SupabaseClient, itemId: string): Promise<Comment[]> {
  const res = await sb.from("content_comments").select("id, item_id, author_id, by_zippie, body, created_at").eq("item_id", itemId).order("created_at");
  if (missing(res.error)) return [];
  fail(res.error);
  return (res.data ?? []) as Comment[];
}

export async function addComment(sb: SupabaseClient, p: { workspaceId: string; itemId: string; userId: string; body: string; mentions: string[]; zippie: boolean }): Promise<Comment> {
  const res = await sb
    .from("content_comments")
    .insert({ workspace_id: p.workspaceId, item_id: p.itemId, author_id: p.userId, body: p.body, mentions: p.mentions, mentions_zippie: p.zippie })
    .select("id, item_id, author_id, by_zippie, body, created_at")
    .single();
  fail(res.error);
  return res.data as Comment;
}

export async function deleteComment(sb: SupabaseClient, id: string) {
  fail((await sb.from("content_comments").delete().eq("id", id)).error);
}

const HISTORY_ROWS = 50;
export async function listActivity(sb: SupabaseClient, itemId: string): Promise<Activity[]> {
  const res = await sb.from("content_activity").select("id, item_id, actor_id, kind, detail, at").eq("item_id", itemId).order("at", { ascending: false }).limit(HISTORY_ROWS);
  if (missing(res.error)) return [];
  fail(res.error);
  return (res.data ?? []) as Activity[];
}

// ─────────────── saved views ───────────────

export type SavedView = { id: string; name: string; config: Record<string, unknown>; position: number };

export async function listViews(sb: SupabaseClient, siteId: string): Promise<SavedView[]> {
  const res = await sb.from("content_views").select("id, name, config, position").eq("site_id", siteId).order("position");
  if (res.error) return [];
  return (res.data ?? []) as SavedView[];
}

export async function addView(sb: SupabaseClient, p: { workspaceId: string; siteId: string; name: string; config: Record<string, unknown>; position: number }): Promise<SavedView> {
  const res = await sb.from("content_views").insert({ workspace_id: p.workspaceId, site_id: p.siteId, name: p.name, config: p.config, position: p.position }).select("id, name, config, position").single();
  fail(res.error);
  return res.data as SavedView;
}

export async function removeView(sb: SupabaseClient, id: string) {
  fail((await sb.from("content_views").delete().eq("id", id)).error);
}

// ─────────────── alerts ───────────────

export type Alert = { id: string; item_id: string | null; kind: "assigned" | "mention" | "review" | "blocked" | "late"; text: string; read_at: string | null; created_at: string };
const INBOX_ROWS = 40;

/** The signed-in user's newest alerts across the workspace. Empty before 109. */
export async function listAlerts(sb: SupabaseClient, workspaceId: string): Promise<Alert[]> {
  const res = await sb.from("content_alerts").select("id, item_id, kind, text, read_at, created_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(INBOX_ROWS);
  if (res.error) return [];
  return (res.data ?? []) as Alert[];
}

export async function readAlerts(sb: SupabaseClient, ids: string[]) {
  if (!ids.length) return;
  fail((await sb.from("content_alerts").update({ read_at: new Date().toISOString() }).in("id", ids)).error);
}
