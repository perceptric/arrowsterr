"use client";

// What's written for one piece: its outline and draft from Zippie, and its article.

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { createDoc } from "@/lib/db";
import { pieceTitle } from "@/lib/planTitles";
import type { PlanPiece } from "@/lib/planView";
import type { RunAuth } from "@/lib/runner";
import { briefIdForItem, docsForItems, getBrief, getDraftForBrief, type FullBrief, type FullDraft } from "@/lib/writerLibrary";
import { usePoll } from "../writer/parts";

const WRITING_POLL_MS = 4000;

/** The article to show. A new `version` is a new text from the writer, so its editor opens again. */
export type PieceDoc = { id: string; version: string };
type Written = { brief: FullBrief | null; draft: FullDraft | null; doc: PieceDoc | null };

const docOf = async (sb: SupabaseClient, itemId: string) => (await docsForItems(sb, [itemId])).get(itemId)?.id ?? null;

/** Articles being started, by piece, so opening a page twice in one moment starts one. */
const starting = new Map<string, Promise<string>>();

/** The article a teammate writes in. A piece has at most one (docs.calendar_item_id is unique), so when someone else
 *  started it first, theirs opens. */
function startArticle(sb: SupabaseClient, workspaceId: string, p: PlanPiece): Promise<string> {
  const start = async () => {
    try {
      return (await createDoc(sb, { workspace_id: workspaceId, site_id: p.site_id, calendar_item_id: p.id, title: pieceTitle(p), content: {} })).id;
    } catch (e) {
      const theirs = await docOf(sb, p.id);
      if (theirs) return theirs;
      throw e;
    }
  };
  const going = starting.get(p.id) ?? start().finally(() => starting.delete(p.id));
  starting.set(p.id, going);
  return going;
}

/** Whether a teammate writes this piece here, so it needs an article to type in. */
export const writtenByHand = (p: PlanPiece) => p.assignee_id !== null && p.shown === "writing" && p.write.kind !== "busy" && p.write.kind !== "review";

/** `written` is null until the first read ends. `error` is why the last read failed. */
export function usePieceArticle({ sb, auth, piece, canEdit }: { sb: SupabaseClient; auth: RunAuth; piece: PlanPiece; canEdit: boolean }) {
  const [written, setWritten] = useState<Written | null>(null);
  const [error, setError] = useState<unknown>(null);
  const latest = useRef(piece);
  useEffect(() => {
    latest.current = piece;
  });
  const { workspaceId } = auth;
  const turns = useRef(0);

  const load = useCallback(async () => {
    const turn = ++turns.current;
    const { id } = latest.current;
    try {
      const briefId = await briefIdForItem(sb, id);
      const [brief, draft] = briefId ? await Promise.all([getBrief(sb, briefId), getDraftForBrief(sb, briefId)]) : [null, null];
      // A finished article being written again waits for its new outline, so it can't be edited meanwhile.
      const generating = draft && draft.status !== "ready" ? draft.status === "generating" : brief?.status === "generating";
      let doc: PieceDoc | null = null;
      if (draft?.status === "ready" && draft.doc_id && !generating) doc = { id: draft.doc_id, version: `${draft.doc_id}:${draft.ready_at}` };
      else if (!generating) {
        const p = latest.current;
        const docId = (await docOf(sb, id)) ?? (canEdit && writtenByHand(p) ? await startArticle(sb, workspaceId, p) : null);
        if (docId) doc = { id: docId, version: docId };
      }
      if (turn !== turns.current) return;
      setWritten({ brief, draft, doc });
      setError(null);
    } catch (e) {
      if (turn === turns.current) setError(e);
    }
  }, [sb, workspaceId, canEdit]);

  // Read again when the plan says the piece moved on, and while Zippie writes.
  const at = JSON.stringify([piece.id, piece.shown, piece.assignee_id, piece.write]);
  useEffect(() => {
    void load();
  }, [load, at]);
  usePoll(piece.write.kind === "busy", WRITING_POLL_MS, () => void load());

  return { written, error, load };
}
