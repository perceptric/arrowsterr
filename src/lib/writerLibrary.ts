// The Agentic Writer's lists, read by the browser as the signed-in member (050 lets members read).
// Topics are calendar items imported into the writer; the Library holds every brief and draft of a brand.
import type { SupabaseClient } from "@supabase/supabase-js";
import { isStale } from "./agent/limits.ts";
import type { BriefStatus, WriterBrief } from "./writerBrief.ts";
import type { DraftStatus, ModuleState, Section } from "./writerDraft.ts";
import { allRows } from "./allRows.ts";
import { NOT_READY } from "@/lib/errors";

// An error naming a writer table, before its migration ran: matches 'relation "public.writer_drafts" does not exist';
// not 'permission denied for table docs'.
// https://regex101.com/?flavor=javascript&regex=writer_&testString=relation%20%22public.writer_drafts%22%20does%20not%20exist%0Apermission%20denied%20for%20table%20docs
const WRITER_TABLE = /writer_/;

const check = <T>(r: { data: T; error: { message: string } | null }) => {
  if (r.error) throw new Error(WRITER_TABLE.test(r.error.message) ? NOT_READY : r.error.message);
  return r.data;
};

/** When a topic went into the writer, or null. The older "Write now" mark counts too. */
export function inWriterAt(extra: Record<string, unknown> | null | undefined): string | null {
  const v = extra?.in_writer_at ?? extra?.write_queued_at;
  return typeof v === "string" && v ? v : null;
}

export type BriefLite = { id: string; item_id: string; status: BriefStatus; step: "research" | "writing" | "done"; error: string | null; version: number; research_run_id: string | null; title: string | null; updated_at: string };
/** visuals: "running" while the visual agent works on the draft's doc (withVisuals). */
export type DraftLite = { id: string; item_id: string; brief_id: string; doc_id: string | null; status: DraftStatus; step: string; error: string | null; version: number; words: number; ready_at: string | null; updated_at: string; visuals?: "running" };
export type Topic = {
  id: string;
  keyword: string;
  status: "planned" | "brief" | "writing" | "review" | "published";
  stage: "bofu" | "mofu" | "tofu" | null;
  due_date: string | null;
  /** The live post's link, once published. */
  url: string | null;
  added: string;
  brief: BriefLite | null;
  draft: DraftLite | null;
};

const BRIEF_COLS = "id, item_id, status, step, error, version, research_run_id, updated_at, title:brief->>h1";
const DRAFT_COLS = "id, item_id, brief_id, doc_id, status, step, error, version, words, ready_at, updated_at";

/**
 * Marks the ready drafts whose doc has a visual agent run going (108_visual_agent.sql), so the screens show Adding
 * visuals and keep asking until it's done. The running runs are few, so they're read whole. Before 108, none are.
 * A run quiet longer than a run can last has lost its job, so it doesn't count.
 */
async function withVisuals(sb: SupabaseClient, drafts: DraftLite[]): Promise<DraftLite[]> {
  if (!drafts.some((d) => d.status === "ready" && d.doc_id)) return drafts;
  const { data, error } = await sb.from("agent_runs").select("doc_id, updated_at").eq("kind", "visuals").eq("status", "running");
  if (error) return drafts;
  const now = Date.now();
  const live = ((data ?? []) as { doc_id: string; updated_at: string | null }[]).filter((r) => !isStale(r.updated_at, now));
  const running = new Set(live.map((r) => r.doc_id));
  return drafts.map((d) => (d.status === "ready" && d.doc_id && running.has(d.doc_id) ? { ...d, visuals: "running" } : d));
}

/**
 * The Library's topics, newest first, with their brief and draft: every piece imported from the Editorial Calendar,
 * and every piece that has a brief or draft even if it was taken out, so nothing written goes missing.
 */
export async function listTopics(sb: SupabaseClient, siteId: string): Promise<Topic[]> {
  const [briefs, drafts] = await Promise.all([sb.from("writer_briefs").select(BRIEF_COLS).eq("site_id", siteId), sb.from("writer_drafts").select(DRAFT_COLS).eq("site_id", siteId)]);
  const b = (check(briefs) ?? []) as unknown as BriefLite[];
  const d = await withVisuals(sb, (check(drafts) ?? []) as unknown as DraftLite[]);
  const written = [...new Set([...b, ...d].map((x) => x.item_id))];
  const cols = "id, keyword, stage, due_date, status, url, extra";
  const [imported, withDocs] = await Promise.all([
    sb.from("calendar_items").select(cols).eq("site_id", siteId).or("extra->>in_writer_at.not.is.null,extra->>write_queued_at.not.is.null"),
    written.length ? sb.from("calendar_items").select(cols).in("id", written) : Promise.resolve({ data: [], error: null }),
  ]);
  type Row = { id: string; keyword: string; stage: Topic["stage"]; status: Topic["status"]; due_date: string | null; url: string | null; extra: Record<string, unknown> | null };
  const items = new Map<string, Row>([...((check(imported) ?? []) as Row[]), ...((check(withDocs) ?? []) as Row[])].map((i) => [i.id, i]));
  const latest = (x: { updated_at: string } | undefined) => x?.updated_at ?? "";
  return [...items.values()]
    .map((i) => {
      const brief = b.find((x) => x.item_id === i.id) ?? null;
      const draft = d.find((x) => x.item_id === i.id) ?? null;
      return { id: i.id, keyword: i.keyword, status: i.status, stage: i.stage, due_date: i.due_date, url: i.url ?? null, added: inWriterAt(i.extra) ?? [latest(brief ?? undefined), latest(draft ?? undefined)].sort().pop() ?? "", brief, draft };
    })
    .sort((x, y) => y.added.localeCompare(x.added));
}

/** What the Drafts list shows of each piece's article: its title, length and last change. */
export type DocLite = { id: string; calendar_item_id: string; title: string; words: number; updated_at: string };

/** The articles of these pieces, by calendar item id, without their text. */
export async function docsForItems(sb: SupabaseClient, itemIds: string[]): Promise<Map<string, DocLite>> {
  if (!itemIds.length) return new Map();
  const rows = check(await sb.from("docs").select("id, calendar_item_id, title, words, updated_at").in("calendar_item_id", itemIds)) as DocLite[] | null;
  return new Map((rows ?? []).map((d) => [d.calendar_item_id, d]));
}

/** Every piece's brief and draft on a site, by calendar item id, for the Editorial Calendar's Write column. */
export async function writerStates(sb: SupabaseClient, siteId: string): Promise<Map<string, { brief: BriefLite | null; draft: DraftLite | null }>> {
  const [briefs, drafts] = await Promise.all([
    allRows((from, to) => sb.from("writer_briefs").select(BRIEF_COLS).eq("site_id", siteId).order("id").range(from, to)),
    allRows((from, to) => sb.from("writer_drafts").select(DRAFT_COLS).eq("site_id", siteId).order("id").range(from, to)),
  ]);
  const out = new Map<string, { brief: BriefLite | null; draft: DraftLite | null }>();
  ((check(briefs) ?? []) as unknown as BriefLite[]).forEach((b) => out.set(b.item_id, { brief: b, draft: out.get(b.item_id)?.draft ?? null }));
  const d = await withVisuals(sb, (check(drafts) ?? []) as unknown as DraftLite[]);
  d.forEach((x) => out.set(x.item_id, { brief: out.get(x.item_id)?.brief ?? null, draft: x }));
  return out;
}

/** One topic's brief and draft, for the Keyword Deep Dive. Null when the writer has none yet. */
export async function writerStateFor(sb: SupabaseClient, itemId: string): Promise<{ brief: BriefLite | null; draft: DraftLite | null }> {
  const [briefs, drafts] = await Promise.all([sb.from("writer_briefs").select(BRIEF_COLS).eq("item_id", itemId).limit(1), sb.from("writer_drafts").select(DRAFT_COLS).eq("item_id", itemId).limit(1)]);
  const b = (check(briefs) ?? []) as unknown as BriefLite[];
  const d = await withVisuals(sb, (check(drafts) ?? []) as unknown as DraftLite[]);
  return { brief: b[0] ?? null, draft: d[0] ?? null };
}

export type FullBrief = BriefLite & { keyword: string; brief: WriterBrief | null; notes: string; note: string | null; approved_at: string | null };
export const getBrief = async (sb: SupabaseClient, id: string) =>
  check(await sb.from("writer_briefs").select("id, item_id, status, step, error, version, research_run_id, updated_at, keyword, brief, notes, note, approved_at").eq("id", id).maybeSingle()) as FullBrief | null;

export type FullDraft = DraftLite & { sections: (Section | null)[]; modules: (ModuleState | null)[]; checked: unknown | null; note: string | null };
/** The draft written from an outline, if there is one yet (one draft per piece). */
export const getDraftForBrief = async (sb: SupabaseClient, briefId: string) =>
  check(await sb.from("writer_drafts").select(`${DRAFT_COLS}, sections, modules, checked, note`).eq("brief_id", briefId).limit(1).maybeSingle()) as FullDraft | null;
/** A piece's outline id from its Calendar item, for links that name the piece. */
export const briefIdForItem = async (sb: SupabaseClient, itemId: string) => (check(await sb.from("writer_briefs").select("id").eq("item_id", itemId).limit(1).maybeSingle()) as { id: string } | null)?.id ?? null;

// ─────────────── labels ───────────────
const STATUS: Record<string, string> = { generating: "Generating", ready: "Ready", approved: "Approved", failed: "Failed" };
export const statusLabel = (s: string) => STATUS[s] ?? s;
