"use client";

// The Content plan's data (docs/content-plan-rebuild.md): it loads and polls the pieces, saves changes, runs each
// piece's next step, adds, and deletes with time to undo. The Calendar, List, Drafts and piece page all use it.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createElement, Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { addDays, byRank, localIsoDay, memberName, type PlanItem } from "@/lib/contentPlan";
import { listPlan, savePiece, savePieceNotes, StaleError, type PieceChange } from "@/lib/contentPlanDb";
import { CONTENT_SLUGS } from "@/lib/contentRoutes";
import { addCalendarItems, deleteCalendarItems, listMembers, restoreCalendarItems, saveSite, type Member, type Profile, type Site } from "@/lib/db";
import { docsFromOutside, draftPreviews, stateOf, type DraftPreview, type Known, type Writer } from "@/lib/draftList";
import { errorText } from "@/lib/errors";
import { readMark } from "@/lib/keptText";
import { statusUpdate } from "@/lib/piece";
import { ClusterChanged, listPlanClusters, saveCluster as writeCluster, type PlanCluster } from "@/lib/planClusters";
import { pieceTitle, savedTitle } from "@/lib/planTitles";
import { asPiece, autoDates, bulkWrite, dayLabel, inDrafts, keywordLines, mergePoll, type PlanPiece } from "@/lib/planView";
import { ranksBefore } from "@/lib/rank";
import { planClosed } from "@/lib/researchUrl";
import { DAILY } from "@/lib/research";
import type { RunAuth } from "@/lib/runner";
import { putStash } from "@/lib/stash";
import { recordUndo } from "@/lib/undo";
import type { WriteState } from "@/lib/writeFlow";
import { writerStates } from "@/lib/writerLibrary";
import { askConfirm } from "../Dialogs";
import type { WriterAccess } from "../research/shared";
import { toast } from "../ui";
import { usePoll } from "../writer/parts";
import { useWriteActions } from "../writer/WriteButton";
import { UndoBar, type People } from "./parts";

const BUSY_POLL_MS = 5000;
const IDLE_POLL_MS = 30_000;
/** Articles from outside the writer change rarely, so a poll reads them at most this often. */
const SLOW_READS_MS = 30_000;
const UNDO_MS = 10_000;
/** After this many tries in a row that saved no date, pieces with none wait for the next visit. */
const FILL_TRIES = 3;
/** Deleting more pieces than this asks first. */
const DELETE_FREELY = 10;
/** After a next step starts, others wait this long: cards move, so a double click would hit whatever took the button's place. */
const ACT_PAUSE_MS = 600;

/** `deleting` is the request once it's sent, true when the pieces are gone. `back` is the way back once someone asks. */
type Deletion = { rows: PlanItem[]; timer: ReturnType<typeof setTimeout>; deleting: Promise<boolean> | null; back: Promise<void> | null };
type ClusterChange = Partial<Pick<PlanCluster, "owner_id" | "launch_on" | "brief">>;
/** A change to a cluster made here. Reads from `until` on started after it was saved, so they have it. */
type ClusterEdit = { key: number; id: string; change: ClusterChange; until: number };
type DateMove = { id: string; from: string | null; to: string | null };

/** The plan can be read but not changed yet: supabase/118_one_status.sql hasn't run. */
export class PlanNotReady extends Error {
  constructor() {
    super("The new Content plan turns on in a few minutes.");
  }
}

/** The address part, and the mark on its history entry, for an open piece: /content-plan?item=<id>. */
export const PIECE_PARAM = "item";

/** Open one piece's page. `details` opens it with its More properties unfolded. */
export function openPiece(id: string, details = false) {
  const params = new URLSearchParams(planClosed(window.location.search));
  params.set(PIECE_PARAM, id);
  const to = `${CONTENT_SLUGS.plan}?${params}`;
  if (to === window.location.pathname + window.location.search) return;
  window.history.pushState({ aw: PIECE_PARAM, details }, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

const STARTING: WriteState = { kind: "busy", label: "Starting" };

const some = (n: number) => (n === 1 ? "1 piece" : `${n} pieces`);

/** Why some pieces kept the date they had: what went wrong, or else that someone else got there first. Nothing when an
 *  earlier change to the piece was refused too, which has said why. */
function keptWhy(errors: unknown[], kept: number): string {
  if (!errors.length) return "";
  const failed = errors.find((e) => !(e instanceof StaleError));
  if (failed) return errorText(failed);
  return kept === 1 ? "Someone changed it first." : "Someone changed them first.";
}

const without = (set: Set<string>, ids: string[]) => new Set([...set].filter((id) => !ids.includes(id)));

/** What's written for the pieces work has begun on, read again when one moves on and while one is being written. */
function usePreviews(sb: SupabaseClient, all: PlanPiece[] | null): Map<string, DraftPreview> {
  const [previews, setPreviews] = useState<Map<string, DraftPreview>>(new Map());
  const pieces = (all ?? []).filter((p) => p.shown !== "planned" || p.write.kind !== "outline");
  const at = JSON.stringify(pieces.map((p) => [p.id, p.write]).sort());
  const load = async () => {
    const ids = (JSON.parse(at) as [string][]).map(([id]) => id);
    if (!ids.length) return;
    // A row without its title and words still says what the piece is, so a failed read shows nothing of its own.
    const read = await draftPreviews(sb, ids).catch(() => null);
    if (read) setPreviews(read);
  };
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the previews; state is set after they load
    void load();
    // Read again only when a piece's writing moved on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, at]);
  usePoll(pieces.some((p) => p.write.kind === "busy"), BUSY_POLL_MS, () => void load());
  return previews;
}

/** Has the server write working titles for the pieces that have none, whichever way they were added. Pieces it was
 *  asked about once aren't asked about again here, so one it can't title never loops. */
function useWorkingTitles(auth: RunAuth, siteId: string, items: PlanItem[] | null, reload: () => Promise<boolean>) {
  const asked = useRef(new Set<string>());
  const running = useRef(false);
  useEffect(() => {
    const bare = (items ?? []).filter((i) => i.status !== "published" && !savedTitle(i) && !asked.current.has(i.id));
    if (!bare.length || running.current) return;
    running.current = true;
    const write = async () => {
      for (const i of bare) asked.current.add(i.id);
      // The plan reads fine on its plain titles, so a call that fails says nothing.
      for (let left = true; left; ) {
        const res = await fetch("/api/plan-titles", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.token()}` }, body: JSON.stringify({ workspaceId: auth.workspaceId, siteId }) }).catch(() => null);
        const out = res?.ok ? ((await res.json()) as { titled: number; left: boolean }) : null;
        if (out?.titled) await reload();
        left = out?.left ?? false;
      }
    };
    void write().finally(() => {
      running.current = false;
    });
  }, [auth, siteId, items, reload]);
}

export function usePlanData({ sb, auth, site, brandId, canEdit, writer: access }: { sb: SupabaseClient; auth: RunAuth; site: Site; brandId: string; canEdit: boolean; writer?: WriterAccess }) {
  const { workspaceId } = auth;
  const [items, setItems] = useState<PlanItem[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [clusterRows, setClusterRows] = useState<PlanCluster[]>([]);
  const [clusterEdits, setClusterEdits] = useState<ClusterEdit[]>([]);
  const [writer, setWriter] = useState<Writer>(new Map());
  const [docs, setDocs] = useState<Map<string, string>>(new Map());
  /** When the reads began that gave the clusters, and each piece's copy on screen (readMark). */
  const [began, setBegan] = useState<{ clusters: number; pieces: Map<string, number> }>({ clusters: 0, pieces: new Map() });
  const [error, setError] = useState<unknown>(null);
  /** Pieces whose next step is on its way to the writer. */
  const [starting, setStarting] = useState<Set<string>>(new Set());
  /** Deleted pieces, from the click on, so no poll brings them back. */
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<{ text: string; undo: () => void } | null>(null);
  /** The person's own day. Each poll checks it, so a page left open past midnight moves on. */
  const [today, setToday] = useState(() => localIsoDay(new Date()));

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
  const newestRead = useRef<Promise<unknown>>(Promise.resolve());
  // What the newest read said, there as soon as it ends and not only after the next render.
  const known = useRef<Known>({ writer: new Map(), docs: new Map() });

  /** Read the plan. A failed read keeps what's on screen and gives false. */
  const load = useCallback(
    (everything: boolean): Promise<boolean> => {
      const turn = ++reads.current.started;
      const mark = readMark();
      const read = async (): Promise<boolean> => {
        const at = Date.now();
        setToday(localIsoDay(new Date(at)));
        const slow = everything || at - reads.current.slowAt >= SLOW_READS_MS;
        try {
          const [plan, team, groups, states] = await Promise.all([
            listPlan(sb, site.id),
            listMembers(sb, workspaceId),
            listPlanClusters(sb, site.id),
            writerStates(sb, site.id),
          ]);
          const outside = slow ? await docsFromOutside(sb, plan.items, states) : null;
          if (turn < reads.current.shown) {
            // A newer read is on screen already. It may have skipped the articles, so these are still the latest.
            if (outside) {
              known.current = { ...known.current, docs: outside };
              setDocs(outside);
            }
            return true;
          }
          reads.current.shown = turn;
          if (slow) reads.current.slowAt = at;
          const held = new Set(saving.current.keys());
          rows.current = mergePoll(plan.items, rows.current, held);
          const read = new Set(plan.items);
          const fresh = rows.current.filter((i) => read.has(i)).map((i) => [i.id, mark] as const);
          setBegan((b) => ({ clusters: mark, pieces: new Map([...b.pieces, ...fresh]) }));
          known.current = { writer: states, docs: outside ?? known.current.docs };
          setItems((mine) => mergePoll(plan.items, mine ?? [], held));
          setMembers(team);
          setClusterRows(groups);
          setClusterEdits((edits) => (edits.length ? edits.filter((e) => turn < e.until) : edits));
          setWriter(states);
          if (outside) setDocs(outside);
          setError(plan.ready ? null : new PlanNotReady());
          return true;
        } catch (e) {
          setError((now: unknown) => (now instanceof PlanNotReady ? now : e));
          return false;
        }
      };
      const reading = read();
      newestRead.current = reading;
      return reading;
    },
    [sb, site.id, workspaceId],
  );
  useEffect(() => {
    void load(true);
  }, [load]);
  const reload = useCallback(() => load(true), [load]);

  const pieces = useMemo(() => {
    if (!items) return null;
    return items
      .filter((i) => !removed.has(i.id))
      .map((i): PlanPiece => {
        const piece = asPiece(i, starting.has(i.id) ? STARTING : stateOf(i, { writer, docs }));
        if (!editable) return { ...piece, next: null };
        const asksZippie = piece.next?.id === "retry" || (piece.next?.id === "write" && !piece.assignee_id);
        return noWriter && piece.next && asksZippie ? { ...piece, next: { ...piece.next, label: "Upgrade" } } : piece;
      });
  }, [items, removed, starting, writer, docs, editable, noWriter]);

  // The pieces as they are now, for work that waits on a question or on other pieces.
  const latest = useRef<{ pieces: PlanPiece[]; removed: Set<string> }>({ pieces: [], removed });
  useEffect(() => {
    latest.current = { pieces: pieces ?? [], removed };
  });
  /** These pieces as the newest read has them. One can show as starting here, so this gives what the writer itself says. */
  const asRead = (ids: string[]) => rows.current.filter((i) => ids.includes(i.id) && !latest.current.removed.has(i.id)).map((i) => asPiece(i, stateOf(i, known.current)));

  /** The clusters with the changes made here, which a read that started before their save doesn't have yet. */
  const clusters = useMemo(
    () => clusterRows.map((c) => clusterEdits.reduce((row, e) => (e.id === c.id ? { ...row, ...e.change } : row), c)),
    [clusterRows, clusterEdits],
  );

  const previews = usePreviews(sb, pieces);
  /** What a piece is called everywhere: its article's or outline's title, or its working title until it has one. */
  const titleOf = useCallback((p: PlanPiece) => previews.get(p.id)?.title || pieceTitle(p), [previews]);
  useWorkingTitles(auth, site.id, editable ? items : null, reload);
  const anyBusy = Boolean(pieces?.some((p) => p.write.kind === "busy"));
  usePoll(true, anyBusy ? BUSY_POLL_MS : IDLE_POLL_MS, () => void load(false));

  const people: People = useMemo(() => {
    const list = members.map((m) => ({ id: m.user_id, name: memberName(m.email) }));
    return { list, name: (id) => (id ? (list.find((p) => p.id === id)?.name ?? "Teammate") : "Zippie") };
  }, [members]);

  // ─────────────── saving ───────────────

  /** Change the rows on screen. Work that follows in the same moment, such as a second drop, sees it too. */
  const edit = (to: (i: PlanItem) => PlanItem) => {
    rows.current = rows.current.map(to);
    setItems((list) => (list ?? []).map(to));
  };
  const put = (row: PlanItem) => edit((i) => (i.id === row.id ? row : i));

  /** Save a change and show it at once. A refused one puts the piece back and gives null. It says why itself, unless
   *  `onRefused` takes the reason, for a caller that saves many pieces and sums them up. */
  async function save(p: PlanItem, change: PieceChange, onRefused?: (e: unknown) => void): Promise<PlanItem | null> {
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
        const toCaller = onRefused && !more;
        if (toCaller) onRefused(e);
        else toast(more ? `Your changes to "${before.keyword}" weren't saved. ${errorText(e)}` : errorText(e), "error");
        put(earlier ? base : before);
        stale = !toCaller && e instanceof StaleError;
        return null;
      }
    };
    edit((i) => (i.id === p.id ? { ...i, ...change } : i));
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

  /** Save a piece's notes over the ones they started `from`. They show in the plan only once they're saved, like a brief.
   *  A refused save says why and gives false. */
  async function saveNotes(p: Pick<PlanItem, "id" | "keyword">, notes: string | null, from: string | null): Promise<boolean> {
    if (!editable) return false;
    const earlier = saving.current.get(p.id);
    let ok = false;
    const write = async () => {
      // One save at a time for a piece, so neither takes the other for someone else's.
      const before = (await earlier) ?? rows.current.find((i) => i.id === p.id) ?? null;
      try {
        const saved = await savePieceNotes(sb, p.id, notes, from);
        ok = true;
        return saved;
      } catch (e) {
        toast(`Your notes for "${p.keyword}" weren't saved. ${errorText(e)}`, "error");
        return before; // changes waiting behind the notes still go ahead
      }
    };
    const running = write();
    saving.current.set(p.id, running);
    const saved = await running;
    if (saving.current.get(p.id) === running) {
      saving.current.delete(p.id);
      if (ok && saved) put(saved);
    }
    return ok;
  }

  const clusterSaves = useRef<{ made: number; last: Promise<unknown> }>({ made: 0, last: Promise.resolve() });
  /** Save a change to a cluster and show it at once. A refused one says why, goes back and gives false. A brief names the
   *  one it started `from`, so it's refused when someone saved another since. It shows here only once it's saved: until
   *  then its box has the words, and a refused one must not have passed for the saved brief. */
  async function saveCluster(c: PlanCluster, change: ClusterChange, from?: string | null): Promise<boolean> {
    if (!editable) return false;
    const key = ++clusterSaves.current.made;
    const edit: ClusterEdit = { key, id: c.id, change, until: Infinity };
    const early = !("brief" in change);
    if (early) setClusterEdits((edits) => [...edits, edit]);
    // One at a time, so the last change made is the last one saved.
    const write = clusterSaves.current.last.then(() => writeCluster(sb, c.id, change, from));
    clusterSaves.current.last = write.catch(() => {});
    try {
      await write;
    } catch (e) {
      setClusterEdits((edits) => edits.filter((x) => x.key !== key));
      toast(`Your change to "${c.name}" wasn't saved. ${errorText(e)}`, "error");
      if (e instanceof ClusterChanged) void load(false);
      return false;
    }
    const until = reads.current.started + 1;
    setClusterEdits((edits) => (early ? edits.map((x) => (x.key === key ? { ...x, until } : x)) : [...edits, { ...edit, until }]));
    return true;
  }

  // ─────────────── a piece's next step ───────────────

  const actions = useWriteActions({ sb, auth, brandId, siteId: site.id, canEdit: editable, onChanged: () => void load(true) });
  useEffect(() => {
    if (actions.error) toast(actions.error, "error");
  }, [actions.error]);

  /** Read the plan before the writer starts, so it never goes by an old screen. False, with the reason said, when that failed. */
  async function readFirst(): Promise<boolean> {
    const read = await load(true);
    if (!read) toast("The plan couldn't be checked, so nothing started. Try again.", "error");
    return read;
  }

  /** Hand the piece to Zippie. It moves to Writing at once, and back if the writer refuses. */
  async function startWriting(p: PlanPiece, change: PieceChange) {
    // Never over a teammate, even one who took the piece since this card was drawn.
    if (p.assignee_id || rows.current.find((i) => i.id === p.id)?.assignee_id) return;
    setStarting((s) => new Set([...s, p.id]));
    try {
      // Someone may have written the piece's article, or a draft may have finished, since this screen last read the plan.
      if (!(await readFirst())) return;
      const free = bulkWrite(asRead([p.id])).start;
      if (!free.length) return toast("That piece changed, so its draft didn't start.", "error");
      const now = free[0];
      if (Object.keys(change).length && !(await save(now, change))) return;
      await actions.act(now, now.write);
      await newestRead.current;
    } finally {
      setStarting((s) => without(s, [p.id]));
    }
  }

  /** Run the piece's next step. */
  async function run(p: PlanPiece) {
    const step = p.next?.id;
    if (!step) return;
    if (step === "write" && p.assignee_id) {
      if (await save(p, { ...statusUpdate("writing", p) } as PieceChange)) openPiece(p.id);
      return;
    }
    if (step === "write" || step === "retry") {
      if (noWriter) return access?.onUpgrade?.();
      return startWriting(p, step === "write" && !p.assigned_zippie ? { assigned_zippie: true } : {});
    }
    if (step === "ready") return void (await save(p, { ...statusUpdate("ready", p) } as PieceChange));
    if (step === "resolve") return void (await save(p, { task_status: "doing" }));
    if (step === "link") return openPiece(p.id, true);
    if (step === "outline") return openPiece(p.id);
    await actions.act(p, p.write);
  }

  const actedAt = useRef(0);
  /** The next step's button. `ready` runs first, for words on the page that have to be saved before it: false stops it. */
  async function act(p: PlanPiece, ready?: () => Promise<boolean>) {
    const now = Date.now();
    if (!editable || !p.next || now - actedAt.current < ACT_PAUSE_MS) return;
    actedAt.current = now;
    if (!ready) return run(p);
    if (!(await ready())) return;
    // Those words may just have been saved on this piece, which is our own change and not someone else's.
    await run({ ...p, rev: rows.current.find((i) => i.id === p.id)?.rev ?? p.rev });
  }

  /** Check a piece again just before its turn, put Zippie on it and give where the writer stands on it. Null passes it
   *  over. The save is refused when a teammate has taken it since. */
  async function claim(id: string): Promise<WriteState | null> {
    const [now] = bulkWrite(asRead([id])).start;
    if (now && (await save(now, { assigned_zippie: true }))) return now.write;
    setStarting((s) => without(s, [id]));
    return null;
  }

  async function startMany(start: PlanPiece[]) {
    const ids = start.map((p) => p.id);
    setStarting((s) => new Set([...s, ...ids]));
    try {
      await actions.actMany(start.map((p) => ({ piece: p, state: p.write })), (p) => claim(p.id));
      await newestRead.current;
    } finally {
      setStarting((s) => without(s, ids));
    }
  }

  /** Start the drafts of the pieces the writer can take. It asks first. True once they're on their way. */
  async function writeMany(ids: string[]): Promise<boolean> {
    const now = Date.now();
    if (!editable || now - actedAt.current < ACT_PAUSE_MS) return false;
    actedAt.current = now;
    const { start, left, why } = bulkWrite(latest.current.pieces.filter((p) => ids.includes(p.id)));
    if (!start.length) return false;
    if (noWriter) {
      access?.onUpgrade?.();
      return false;
    }
    const drafts = start.length === 1 ? "1 draft will start." : `${start.length} drafts will start.`;
    const about = { icon: "board", kind: "Content plan", name: some(start.length) };
    if (!(await askConfirm({ title: "Write drafts", text: left ? `${drafts} ${left} left out: ${why}.` : drafts, action: "Write", danger: false, about }))) return false;
    actedAt.current = Date.now();
    const agreed = start.map((p) => p.id);
    setStarting((s) => new Set([...s, ...agreed]));
    // A piece can change while the question is open, or before it on an old screen, so only those that can still start do.
    const read = await readFirst();
    const fresh = bulkWrite(read ? asRead(agreed) : []);
    const going = fresh.start.map((p) => p.id);
    setStarting((s) => without(s, agreed.filter((id) => !going.includes(id))));
    if (!read) return false;
    if (!going.length) toast("Those pieces changed, so no drafts started.", "error");
    else if (fresh.left) toast(`${fresh.left} more left out: ${fresh.why}.`);
    if (going.length) void startMany(fresh.start);
    return true;
  }

  // ─────────────── undo, dates, adding and deleting ───────────────

  /** The page has closed, and its Undo bar with it. */
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const offerUndo = (text: string, undo: () => void) => setNote({ text, undo });
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), UNDO_MS);
    return () => clearTimeout(t);
  }, [note]);

  /** Save these dates. A piece whose date changed since, or that went live, keeps what it has, and so does a refused one.
   *  Gives the moves that hold now, and why any others don't. */
  async function applyDates(todo: DateMove[]): Promise<{ held: DateMove[]; why: string }> {
    const errors: unknown[] = [];
    const results = await Promise.all(
      todo.map(async ({ id, from, to }) => {
        const row = rows.current.find((i) => i.id === id);
        // There already, or on its way there.
        if (row?.due_date === to) return !saving.current.has(id) || Boolean(await saving.current.get(id));
        if (!row || row.due_date !== from || row.status === "published") {
          errors.push(new StaleError());
          return false;
        }
        return Boolean(await save(row, { due_date: to }, (e) => errors.push(e)));
      }),
    );
    if (errors.some((e) => e instanceof StaleError)) void load(false);
    const held = todo.filter((_, i) => results[i]);
    return { held, why: keptWhy(errors, todo.length - held.length) };
  }

  /** Give pieces a date, or take it away with null, as one step for Undo. It says what was saved once it is, and how many
   *  pieces kept what they had. */
  async function setDates(list: { id: string; due_date: string | null }[]) {
    if (!editable) return;
    const moves = list.flatMap(({ id, due_date }): DateMove[] => {
      const row = rows.current.find((i) => i.id === id);
      return row && row.due_date !== due_date && row.status !== "published" ? [{ id, from: row.due_date, to: due_date }] : [];
    });
    if (!moves.length) return;
    const only = moves.length === 1 ? moves[0] : null;
    const first = applyDates(moves);
    /** For Undo and redo. The caller says what the error holds. */
    const step = async (todo: DateMove[]) => {
      const { held, why } = await applyDates(todo);
      const kept = todo.length - held.length;
      if (kept) throw new Error(`${some(kept)} kept ${kept === 1 ? "its date" : "their dates"}. ${why}`);
    };
    const undo = async () => {
      const { held } = await first;
      if (!held.length) throw new Error("It wasn't saved.");
      await step(held.map(({ id, from, to }) => ({ id, from: to, to: from })));
    };
    const label = only ? `moving "${rows.current.find((i) => i.id === only.id)!.keyword}"` : "scheduling pieces";
    recordUndo({ label, undo, redo: async () => step((await first).held) });

    const { held, why } = await first;
    if (!held.length) {
      if (why) toast(only ? why : `No pieces were scheduled. ${why}`, "error");
      return;
    }
    const kept = moves.length - held.length;
    const all = only ? (only.to ? `Moved to ${dayLabel(only.to, today)}` : "Date removed") : `${some(held.length)} scheduled`;
    const said = kept ? `${all}. ${kept} ${kept === 1 ? "wasn't" : "weren't"}. ${why}` : all;
    if (kept && gone.current) return toast(said, "error");
    offerUndo(said, () => void undo().catch((e) => toast(errorText(e), "error")));
  }

  // Every piece gets a day, however it was added, so the calendar is always full.
  const pace = site.profile.planBrief?.perWeek ?? DAILY;
  const filling = useRef(false);
  const fillsFailed = useRef(0);
  useEffect(() => {
    const undated = (pieces ?? []).filter((p) => !p.due_date && p.shown !== "published");
    if (!editable || !undated.length || filling.current || fillsFailed.current >= FILL_TRIES) return;
    filling.current = true;
    const taken = pieces!.flatMap((p) => p.due_date ?? []);
    const moves = autoDates(undated, taken, addDays(today, 1), pace).map(({ id, due_date }) => ({ id, from: null, to: due_date }));
    void applyDates(moves).then(({ held }) => {
      filling.current = false;
      fillsFailed.current = held.length ? 0 : fillsFailed.current + 1;
    });
  });

  /** Change how many pieces go out a week, and spread the ones nobody has started over the days again. */
  async function setPace(perWeek: number) {
    try {
      // The site is read again, so nothing newer is lost.
      const { data, error } = await sb.from("sites").select("name, profile").eq("id", site.id).single();
      if (error) throw new Error(error.message);
      const fresh = data as { name: string; profile: Profile };
      const next = { ...site, ...fresh, profile: { ...fresh.profile, planBrief: { ...fresh.profile.planBrief, perWeek } } };
      await saveSite(sb, next);
      putStash(`site:${brandId}`, next);
    } catch (e) {
      return toast(errorText(e), "error");
    }
    const all = latest.current.pieces;
    const open = all.filter((p) => p.shown === "planned" && !inDrafts(p));
    const taken = all.filter((p) => !open.includes(p)).flatMap((p) => p.due_date ?? []);
    await setDates(autoDates(open, taken, addDays(today, 1), perWeek));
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
  /** Makes a waiting delete final and waits for it, before its pieces are added again. */
  async function settle() {
    const d = waiting.current;
    finishDelete();
    await d?.deleting;
  }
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
    // Rows move up into the place of the ones that go, so a double click on Delete would hit a next step.
    actedAt.current = Date.now();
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

  return { pieces, previews, titleOf, today, clusters, people, began, error, noWriter, reload, save, saveNotes, saveCluster, act, writeAgain: actions.writeAgain, writeMany, remove, settle, add, pace, setPace, overlays };
}

export type PlanData = ReturnType<typeof usePlanData>;
