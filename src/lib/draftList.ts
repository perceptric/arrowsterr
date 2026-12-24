// Drafts, wherever they show (the Content plan's Drafts and Zippie's card): which pieces are in, what each one needs
// next, and a first look at what's written. The browser reads it as the signed-in member, and the server for one
// workspace's site.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlanItem } from "./contentPlan.ts";
import { inBatches, listPlan } from "./contentPlanDb.ts";
import { asPiece, inDrafts, type PlanPiece } from "./planView.ts";
import { writeState, type WriteState } from "./writeFlow.ts";
import { docsForItems, writerStates, type BriefLite, type DraftLite } from "./writerLibrary.ts";

export type Writer = Map<string, { brief: BriefLite | null; draft: DraftLite | null }>;
/** What the writer has made: its briefs and drafts by piece id, and the articles from outside it. */
export type Known = { writer: Writer; docs: Map<string, string> };

/** The articles the writer didn't make: written by hand, uploads, Google Docs and your AI's drafts. A piece whose own
 *  draft stopped can have one too. A blank one doesn't count: a teammate's piece gets it the first time it opens. */
export async function docsFromOutside(sb: SupabaseClient, items: PlanItem[], writer: Writer): Promise<Map<string, string>> {
  const ids = items.filter((i) => i.status !== "published" && writer.get(i.id)?.draft?.status !== "ready").map((i) => i.id);
  const found = await inBatches(ids, (batch) => docsForItems(sb, batch));
  return new Map(found.flatMap((docs) => [...docs].filter(([, doc]) => doc.words > 0).map(([itemId, doc]) => [itemId, doc.id] as const)));
}

/** Where the writer stands on a piece. */
export function stateOf(i: PlanItem, { writer, docs }: Known): WriteState {
  const w = writer.get(i.id);
  return writeState({ item: i, brief: w?.brief ?? null, draft: w?.draft ?? null, docId: docs.get(i.id) });
}

// ─────────────── what each draft needs ───────────────

export type DraftGroupId = "attention" | "outline" | "ready" | "writing";
/** In the order people deal with them: what's stuck, what waits on them, then what's under way. */
export const DRAFT_GROUPS: { id: DraftGroupId; label: string; one: string }[] = [
  { id: "attention", label: "Needs attention", one: "Needs attention" },
  { id: "outline", label: "Outlines to review", one: "Outline to review" },
  { id: "ready", label: "Ready to publish", one: "Ready to publish" },
  { id: "writing", label: "Being written", one: "Being written" },
];

export function draftGroup(p: PlanPiece): DraftGroupId {
  if (p.needs !== null) return "attention";
  if (p.shown === "ready") return "ready";
  if (!p.assignee_id && (p.write.kind === "review" || p.write.kind === "draft")) return "outline";
  return "writing";
}

/** After every real date, so a piece with none goes last. */
const NO_DATE = "9999-12-31";

/** The drafts among these pieces by what they need, soonest due first. Empty groups are left out. */
export function draftGroups(pieces: PlanPiece[]): { id: DraftGroupId; label: string; one: string; pieces: PlanPiece[] }[] {
  const day = (p: PlanPiece) => p.due_date ?? NO_DATE;
  const drafts = pieces.filter(inDrafts).sort((a, b) => day(a).localeCompare(day(b)));
  return DRAFT_GROUPS.map((g) => ({ ...g, pieces: drafts.filter((p) => draftGroup(p) === g.id) })).filter((g) => g.pieces.length > 0);
}

// ─────────────── a first look at the text ───────────────

/** `written` counts the parts done so far, and is null unless the draft is being written part by part. */
export type DraftPreview = { title: string | null; headings: string[]; words: number; written: number | null; at: string | null };

/** How many headings a preview has room for. */
const HEADINGS = 5;
// Only the headings are read, since a whole outline is large.
const HEADING_COLS = Array.from({ length: HEADINGS }, (_, n) => `h${n}:brief->outline->${n}->>h2`).join(", ");

type BriefHead = { item_id: string; title: string | null; updated_at: string } & Record<`h${number}`, string | null>;
type DraftHead = { item_id: string; status: string; step: string; words: number; updated_at: string };

/** What's written for each piece so far, by piece id. */
export async function draftPreviews(sb: SupabaseClient, ids: string[]): Promise<Map<string, DraftPreview>> {
  const rows = <T>(r: { data: unknown; error: { message: string } | null }) => {
    if (r.error) throw new Error(r.error.message);
    return (r.data ?? []) as T[];
  };
  const read = async (batch: string[]) => {
    const [briefs, drafts, docs] = await Promise.all([
      sb.from("writer_briefs").select(`item_id, title:brief->>h1, updated_at, ${HEADING_COLS}`).in("item_id", batch).then(rows<BriefHead>),
      sb.from("writer_drafts").select("item_id, status, step, words, updated_at").in("item_id", batch).then(rows<DraftHead>),
      docsForItems(sb, batch),
    ]);
    const going = drafts.filter((d) => d.status === "generating" && d.step === "sections").map((d) => d.item_id);
    const parts = going.length ? await sb.from("writer_drafts").select("item_id, sections").in("item_id", going).then(rows<{ item_id: string; sections: unknown[] | null }>) : [];
    return batch.map((id): [string, DraftPreview] => {
      const brief = briefs.find((b) => b.item_id === id);
      const draft = drafts.find((d) => d.item_id === id);
      const doc = docs.get(id);
      const part = parts.find((p) => p.item_id === id);
      const times = [brief?.updated_at, draft?.updated_at, doc?.updated_at].filter((t): t is string => Boolean(t)).sort();
      return [
        id,
        {
          title: doc?.title || brief?.title || null,
          headings: Array.from({ length: HEADINGS }, (_, n) => brief?.[`h${n}`]).filter((h): h is string => Boolean(h)),
          words: doc?.words || (draft?.status === "ready" ? draft.words : 0),
          written: part ? (part.sections ?? []).filter(Boolean).length : null,
          at: times.at(-1) ?? null,
        },
      ];
    });
  };
  return new Map((await inBatches(ids, read)).flat());
}

/** Every draft of a site, with its first look, for the places that don't have the plan open. */
export async function loadDrafts(sb: SupabaseClient, siteId: string): Promise<{ pieces: PlanPiece[]; previews: Map<string, DraftPreview> }> {
  const [plan, writer] = await Promise.all([listPlan(sb, siteId), writerStates(sb, siteId)]);
  const known = { writer, docs: await docsFromOutside(sb, plan.items, writer) };
  const pieces = plan.items.map((i) => asPiece(i, stateOf(i, known))).filter(inDrafts);
  return { pieces, previews: await draftPreviews(sb, pieces.map((p) => p.id)) };
}

/** "2,140 words", "3 parts written" or "" for how much is there. */
export function amountWritten(preview: DraftPreview | undefined): string {
  if (!preview) return "";
  if (preview.written !== null) return preview.written ? `${preview.written} ${preview.written === 1 ? "part" : "parts"} written` : "";
  return preview.words ? `${preview.words.toLocaleString("en-US")} words` : "";
}
