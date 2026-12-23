"use client";

// The Content plan's data (docs/content-plan-rebuild.md): it loads and polls the pieces, saves changes, runs each
// piece's next step, adds, and deletes with time to undo. The Board, List, Calendar and piece page all use it.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createElement, Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { byRank, memberName, type PlanItem } from "@/lib/contentPlan";
import { listCovers, listParts, listPlan, listPlanClusters, inBatches, savePiece, StaleError, type PieceChange, type PlanCluster } from "@/lib/contentPlanDb";
import { addCalendarItems, deleteCalendarItems, listMembers, restoreCalendarItems, type Member, type Site } from "@/lib/db";
import { errorText } from "@/lib/errors";
import { canMove, statusUpdate, type PieceStatus } from "@/lib/piece";
import { asPiece, keywordLines, mergePoll, type DraftParts, type PlanPiece } from "@/lib/planView";
import { ranksBefore } from "@/lib/rank";
import type { RunAuth } from "@/lib/runner";
import { recordUndo } from "@/lib/undo";
import { writeState, type WriteState } from "@/lib/writeFlow";
import { docsForItems, writerStates, type BriefLite, type DraftLite } from "@/lib/writerLibrary";
import { askConfirm } from "../Dialogs";
import { post, type WriterAccess } from "../research/shared";
import { toast } from "../ui";
import { usePoll } from "../writer/parts";
import { useWriteActions } from "../writer/WriteButton";
import { UndoBar, type People } from "./parts";

const BUSY_POLL_MS = 5000;
const IDLE_POLL_MS = 30_000;
/** Featured images and articles from outside the writer change rarely, so a poll reads them at most this often. */
const SLOW_READS_MS = 30_000;
const UNDO_MS = 10_000;
/** Deleting more pieces than this asks first. */
const DELETE_FREELY = 10;
/** After a next step starts, others wait this long: cards move, so a double click would hit whatever took the button's place. */
const ACT_PAUSE_MS = 600;

type Writer = Map<string, { brief: BriefLite | null; draft: DraftLite | null }>;
/** `deleting` is the request once it's sent, true when the pieces are gone. `back` is the way back once someone asks. */
type Deletion = { rows: PlanItem[]; timer: ReturnType<typeof setTimeout>; deleting: Promise<boolean> | null; back: Promise<void> | null };
type DateMove = { id: string; from: string | null; to: string | null };

/** The plan can be read but not changed yet: supabase/117_one_status.sql hasn't run. */
export class PlanNotReady extends Error {
  constructor() {
    super("The new Content plan turns on in a few minutes.");
  }
}

/** Open one piece. The Drafts page shows it, until pieces have their own page. */
export function openPiece(id: string) {
  window.history.pushState(null, "", `/drafts?item=${encodeURIComponent(id)}`);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

const STARTING: WriteState = { kind: "busy", label: "Starting" };

const some = (n: number) => (n === 1 ? "1 piece" : `${n} pieces`);

const without = (set: Set<string>, ids: string[]) => new Set([...set].filter((id) => !ids.includes(id)));

/** The articles of pieces the writer knows nothing about: uploads, Google Docs and your AI's drafts. */
async function docsFromOutside(sb: SupabaseClient, items: PlanItem[], writer: Writer): Promise<Map<string, string>> {
  const ids = items.filter((i) => i.status !== "published" && !writer.has(i.id)).map((i) => i.id);
  const found = await inBatches(ids, (batch) => docsForItems(sb, batch));
  return new Map(found.flatMap((docs) => [...docs].map(([itemId, doc]) => [itemId, doc.id] as const)));
}

export function usePlanData({ sb, auth, site, brandId, canEdit, writer: access }: { sb: SupabaseClient; auth: RunAuth; site: Site; brandId: string; canEdit: boolean; writer?: WriterAccess }) {
  const { workspaceId, token } = auth;
  const [items, setItems] = useState<PlanItem[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [clusters, setClusters] = useState<PlanCluster[]>([]);
  const [writer, setWriter] = useState<Writer>(new Map());
  const [docs, setDocs] = useState<Map<string, string>>(new Map());
  const [images, setImages] = useState<Map<string, string>>(new Map());
  const [parts, setParts] = useState<Map<string, DraftParts>>(new Map());
  const [clicks, setClicks] = useState<Record<string, number[]>>({});
  const [error, setError] = useState<unknown>(null);
  /** Pieces whose next step is on its way to the writer. */
  const [starting, setStarting] = useState<Set<string>>(new Set());
  /** Deleted pieces, from the click on, so no poll brings them back. */
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<{ text: string; undo: () => void } | null>(null);

  const editable = canEdit && !(error instanceof PlanNotReady);
  const noWriter = Boolean(access && !access.open);

  // The rows on screen, for work that ends after the render that started it.
  const rows = useRef<PlanItem[]>([]);
  useEffect(() => {
    rows.current = items ?? [];
  });

  // ─────────────── loading ───────────────

  const saving = useRef(new Map<string, Promise<PlanItem | null>>());
  const reads = useRef({ started: 0, shown: 0, slowAt: 0 });
  const newestRead = useRef<Promise<void>>(Promise.resolve());

  const load = useCallback(
    (everything: boolean) => {
      const turn = ++reads.current.started;
      const read = async () => {
        const at = Date.now();
        const slow = everything || at - reads.current.slowAt >= SLOW_READS_MS;
        try {
          // Images and progress only dress the cards, so the plan never waits on their errors.
          const [plan, team, groups, states, progress, covers] = await Promise.all([
            listPlan(sb, site.id),
            listMembers(sb, workspaceId),
            listPlanClusters(sb, site.id),
            writerStates(sb, site.id),
            listParts(sb, site.id).catch(() => null),
            slow ? listCovers(sb, site.id).catch(() => null) : null,
          ]);
          const outside = slow ? await docsFromOutside(sb, plan.items, states) : null;
          if (turn < reads.current.shown) return; // a newer read is on screen already
          reads.current.shown = turn;
          if (slow) reads.current.slowAt = at;
          const held = new Set(saving.current.keys());
          setItems((mine) => mergePoll(plan.items, mine ?? [], held));
          setMembers(team);
          setClusters(groups);
          setWriter(states);
          if (progress) setParts(progress);
          if (covers) setImages(covers);
          if (outside) setDocs(outside);
          setError(plan.ready ? null : new PlanNotReady());
        } catch (e) {
          setError((now: unknown) => (now instanceof PlanNotReady ? now : e));
        }
      };
      newestRead.current = read();
      return newestRead.current;
    },
    [sb, site.id, workspaceId],
  );
  useEffect(() => {
    void load(true);
  }, [load]);
  const reload = useCallback(() => load(true), [load]);

  const liveIds = useMemo(() => (items ?? []).filter((i) => i.status === "published").map((i) => i.id).sort().join(), [items]);
  useEffect(() => {
    if (!liveIds) return;
    let current = true;
    post<{ clicks?: Record<string, number[]> }>({ workspaceId, token }, "/api/seo-analytics", { action: "clicks", brandId })
      .then((r) => current && setClicks(r.clicks ?? {}))
      .catch(() => {}); // a card without its clicks is still a card
    return () => {
      current = false;
    };
  }, [workspaceId, token, brandId, liveIds]);

  const pieces = useMemo(() => {
    if (!items) return null;
    return items
      .filter((i) => !removed.has(i.id))
      .map((i): PlanPiece => {
        const w = writer.get(i.id);
        const state = starting.has(i.id) ? STARTING : writeState({ item: i, brief: w?.brief ?? null, draft: w?.draft ?? null, docId: docs.get(i.id) });
        const piece = asPiece(i, state, images.get(i.id) ?? null, parts.get(i.id) ?? null);
        if (!editable) return { ...piece, next: null };
        const asksZippie = piece.next?.id === "retry" || (piece.next?.id === "write" && !piece.assignee_id);
        return noWriter && piece.next && asksZippie ? { ...piece, next: { ...piece.next, label: "Upgrade" } } : piece;
      });
  }, [items, removed, starting, writer, docs, images, parts, editable, noWriter]);

  const anyBusy = Boolean(pieces?.some((p) => p.write.kind === "busy"));
  usePoll(true, anyBusy ? BUSY_POLL_MS : IDLE_POLL_MS, () => void load(false));

  const people: People = useMemo(() => {
    const list = members.map((m) => ({ id: m.user_id, name: memberName(m.email) }));
    return { list, name: (id) => (id ? (list.find((p) => p.id === id)?.name ?? "Teammate") : "Zippie") };
  }, [members]);

  // ─────────────── saving ───────────────

  const put = (row: PlanItem) => setItems((list) => (list ?? []).map((i) => (i.id === row.id ? row : i)));

  /** Save a change and show it at once. A refused one says why, puts the piece back and gives null. */
  async function save(p: PlanItem, change: PieceChange): Promise<PlanItem | null> {
    if (!editable) return null;
    const before = rows.current.find((i) => i.id === p.id) ?? p;
    const earlier = saving.current.get(p.id);
    let stale = false;
    const write = async () => {
      // A change made while the last one saves goes on top of it, so it isn't taken for someone else's.
      const base = earlier ? await earlier : { ...before, rev: p.rev };
      if (!base) return null; // the earlier one was refused and said why
      try {
        return await savePiece(sb, base, change);
      } catch (e) {
        // Changes waiting behind this one are dropped with it.
        const more = saving.current.get(p.id) !== running;
        toast(more ? `Your changes to "${before.keyword}" weren't saved. ${errorText(e)}` : errorText(e), "error");
        put(earlier ? base : before);
        stale = e instanceof StaleError;
        return null;
      }
    };
    setItems((list) => (list ?? []).map((i) => (i.id === p.id ? { ...i, ...change } : i)));
    const running = write();
    saving.current.set(p.id, running);
    const saved = await running;
    if (saving.current.get(p.id) === running) {
      saving.current.delete(p.id);
      if (saved) put(saved);
    }
    if (stale) void load(false);
    return saved;
  }

  // ─────────────── a piece's next step ───────────────

  const actions = useWriteActions({ sb, auth, brandId, siteId: site.id, canEdit: editable, onChanged: () => void load(true) });
  useEffect(() => {
    if (actions.error) toast(actions.error, "error");
  }, [actions.error]);

  /** Hand the piece to Zippie. It moves to Writing at once, and back if the writer refuses. */
  async function startWriting(p: PlanPiece, change: PieceChange) {
    // Never over a teammate, even one who took the piece since this card was drawn.
    if (p.assignee_id || rows.current.find((i) => i.id === p.id)?.assignee_id) return;
    setStarting((s) => new Set([...s, p.id]));
    try {
      if (Object.keys(change).length && !(await save(p, change))) return;
      await actions.act(p, p.write);
      await newestRead.current;
    } finally {
      setStarting((s) => without(s, [p.id]));
    }
  }

  /** Run the piece's next step. A drag to Writing saves its place on the board with it. */
  async function run(p: PlanPiece, place: PieceChange = {}) {
    const step = p.next?.id;
    if (!step) return;
    if (step === "write" && p.assignee_id) {
      if (await save(p, { ...place, ...statusUpdate("writing", p) } as PieceChange)) openPiece(p.id);
      return;
    }
    if (step === "write" || step === "retry") {
      if (noWriter) return access?.onUpgrade?.();
      return startWriting(p, step === "write" && !p.assigned_zippie ? { ...place, assigned_zippie: true } : place);
    }
    if (step === "ready") return void (await save(p, { ...place, ...statusUpdate("ready", p) } as PieceChange));
    if (step === "resolve") return void (await save(p, { ...place, task_status: "doing" }));
    if (Object.keys(place).length && !(await save(p, place))) return;
    if (step === "link") return openPiece(p.id);
    await actions.act(p, p.write);
  }

  const actedAt = useRef(0);
  /** The next step's button. */
  async function act(p: PlanPiece) {
    const now = Date.now();
    if (!editable || !p.next || now - actedAt.current < ACT_PAUSE_MS) return;
    actedAt.current = now;
    await run(p);
  }

  /** Drop a piece on a column, at a rank. In its own column only its place changes. */
  async function move(p: PlanPiece, to: PieceStatus, rank: string) {
    if (!editable || !canMove(p, p.write, to)) return;
    if (to === p.shown) return void (await save(p, { rank }));
    if (p.assignee_id) return void (await save(p, { rank, ...statusUpdate(to, p) } as PieceChange));
    await run(p, { rank });
  }

  // ─────────────── undo, dates, adding and deleting ───────────────

  const offerUndo = (text: string, undo: () => void) => setNote({ text, undo });
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [note]);

  /** Change many dates as one step for Undo. */
  async function setDates(list: { id: string; due_date: string | null }[]) {
    if (!editable) return;
    const moves = list.flatMap(({ id, due_date }): DateMove[] => {
      const row = rows.current.find((i) => i.id === id);
      return row && row.due_date !== due_date ? [{ id, from: row.due_date, to: due_date }] : [];
    });
    if (!moves.length) return;
    // A piece whose date changed since keeps the newer one.
    const apply = (todo: DateMove[]) =>
      Promise.all(
        todo.map(({ id, from, to }) => {
          const row = rows.current.find((i) => i.id === id);
          return row && row.due_date === from ? save(row, { due_date: to }) : null;
        }),
      );
    const undo = () => apply(moves.map(({ id, from, to }) => ({ id, from: to, to: from })));
    recordUndo({ label: "scheduling pieces", undo, redo: () => apply(moves) });
    offerUndo(`${some(moves.length)} scheduled`, undo);
    await apply(moves);
  }

  /** Add a piece for each line of text, at the top of Planned. True once they're on the plan. */
  async function add(text: string, opts: { cluster_id?: string | null; due_date?: string | null } = {}): Promise<boolean> {
    const keywords = keywordLines(text);
    if (!editable || !keywords.length) return false;
    const ranks = ranksBefore([...rows.current].sort(byRank)[0]?.rank ?? null, keywords.length);
    const blank = { site_id: site.id, secondary: [], stage: null, theme: null, volume: null, difficulty: null, intent: null, cpc: null, source: "plan", ...opts };
    try {
      const added = await addCalendarItems(sb, workspaceId, keywords.map((keyword, i) => ({ ...blank, keyword, rank: ranks[i] })));
      const known = keywords.length - added;
      if (!added) toast(known === 1 ? "That keyword is on the plan already" : "Those keywords are on the plan already", "error");
      else toast(known ? `${some(added)} added. ${known} on the plan already.` : `${some(added)} added`);
      await load(true);
      return true;
    } catch (e) {
      toast(errorText(e), "error");
      return false;
    }
  }

  const waiting = useRef<Deletion | null>(null);
  /** Make the waiting delete final. */
  const finishDelete = useCallback(() => {
    const d = waiting.current;
    if (!d) return;
    clearTimeout(d.timer);
    waiting.current = null;
    const ids = d.rows.map((r) => r.id);
    d.deleting = deleteCalendarItems(sb, ids).then(
      () => true,
      (e) => {
        setRemoved((r) => without(r, ids));
        toast(errorText(e), "error");
        return false;
      },
    );
  }, [sb]);
  // Leaving the page makes it final.
  useEffect(() => finishDelete, [finishDelete]);

  async function restore(d: Deletion) {
    const ids = d.rows.map((r) => r.id);
    if (waiting.current === d) {
      clearTimeout(d.timer);
      waiting.current = null;
      return setRemoved((r) => without(r, ids));
    }
    // A delete on its way lands first, or it would take the restored pieces too. A refused one left them on the plan.
    if (!(await d.deleting)) return;
    await restoreCalendarItems(sb, d.rows.map((r) => ({ ...r, workspace_id: workspaceId })));
    setRemoved((r) => without(r, ids));
    await load(true);
  }

  /** Undo a delete, once however often it's asked. A refused one can be asked for again. */
  function bringBack(d: Deletion): Promise<void> {
    d.back ??= restore(d).catch((e) => {
      d.back = null;
      throw new Error(errorText(e));
    });
    return d.back;
  }

  /** Take pieces off the plan, with 10 seconds to undo. Many at once ask first. */
  async function remove(ids: string[]) {
    if (!editable) return;
    const gone = rows.current.filter((i) => ids.includes(i.id));
    if (!gone.length) return;
    const about = { icon: "board", kind: "Content plan", name: some(gone.length) };
    if (gone.length > DELETE_FREELY && !(await askConfirm({ title: "Delete pieces", text: "They come off the Content plan.", action: "Delete", about }))) return;
    finishDelete();
    const deletion: Deletion = { rows: gone, timer: setTimeout(finishDelete, UNDO_MS), deleting: null, back: null };
    waiting.current = deletion;
    setRemoved((r) => new Set([...r, ...gone.map((g) => g.id)]));
    recordUndo({ label: gone.length === 1 ? `deleting "${gone[0].keyword}"` : "deleting pieces", undo: () => bringBack(deletion) });
    offerUndo(`${some(gone.length)} deleted`, () => void bringBack(deletion).catch((e) => toast(`${some(gone.length)} couldn't be brought back. ${errorText(e)}`, "error")));
  }

  const undoNote = () => {
    note?.undo();
    setNote(null);
  };
  const overlays: ReactNode = createElement(Fragment, null, actions.overlays, note ? createElement(UndoBar, { text: note.text, onUndo: undoNote }) : null);

  return { pieces, clusters, people, clicks, error, reload, save, act, move, remove, add, setDates, overlays };
}

export type PlanData = ReturnType<typeof usePlanData>;
