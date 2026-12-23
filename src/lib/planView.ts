// What the Content plan's Board, List and Calendar show (docs/content-plan-rebuild.md, section 2): columns, groups,
// sorting, calendar days and auto dates. Pure.

import { addDays, byRank, daysBetween, localIsoDay, shortDate, type PlanItem } from "./contentPlan.ts";
import { attention, NEEDS_ATTENTION, nextAction, PIECE_STATUSES, pieceStatus, type PieceAction, type PieceStatus } from "./piece.ts";
import { slots } from "./research.ts";
import type { WriteState } from "./writeFlow.ts";

/** The most H2s an outline can hold: MAX_H2S in writerBrief.ts, which is too big to load in the browser for a number. */
export const OUTLINE_PARTS = 30;
/** How far a draft is: the sections it will have, and how many are written. */
export type DraftParts = { total: number; done: number };

/** A piece with everything a card or a row draws: its shown status, why it needs attention, its next step and, while
 *  Zippie writes it, how far the draft is. */
export type PlanPiece = PlanItem & { shown: PieceStatus; needs: string | null; next: PieceAction | null; write: WriteState; image: string | null; parts: DraftParts | null };

export type ListSort = "rank" | "volume" | "due";

/** How many cards a board column shows before "Show more". */
export const BOARD_PAGE = 30;

const NO_CLUSTER_GROUP = { id: "", name: "No cluster" };
const WEEK_DAYS = 7;
const MONTH_PREFIX = 8; // "2027-01-"
/** Longer than any month, so this many days after the 1st is always in the next one. */
const PAST_A_MONTH = 31;
/** A missing volume sorts below a volume of 0. */
const NO_VOLUME = -1;
/** A date this close to today reads right without its year. */
const NEAR_DAYS = 180;
/** Pages closest to a sale get the first dates. */
const STAGE_ORDER: PlanItem["stage"][] = ["bofu", "mofu", "tofu"];
/** The volume at which each level above 1 starts. */
const VOLUME_STEPS = [100, 400, 900];
/** The difficulty at which each word after "Easy" starts. */
const MEDIUM_KD = 30;
const HARD_KD = 50;
const VERY_HARD_KD = 70;

export const asPiece = (i: PlanItem, w: WriteState, image: string | null, parts: DraftParts | null = null): PlanPiece => ({
  ...i,
  shown: pieceStatus(i, w),
  needs: attention(i, w),
  next: nextAction(i, w),
  write: w,
  image,
  parts,
});

/** The plan after a poll. A piece being saved, or saved after the poll read it, keeps the copy on screen. */
export function mergePoll(fresh: PlanItem[], mine: PlanItem[], saving: Set<string>): PlanItem[] {
  const shown = new Map(mine.map((p) => [p.id, p]));
  return fresh.map((f) => {
    const own = shown.get(f.id);
    return own && (saving.has(f.id) || own.rev > f.rev) ? own : f;
  });
}

// Any run of spaces, so "CRM  Tools" and "crm tools" compare the same: matches "  "; rejects "a". https://regex101.com/?regex=%5Cs%2B&testString=CRM%20%20Tools
const SPACES = /\s+/g;

/** The keywords in a box of text, one a line, without blanks or repeats. */
export function keywordLines(text: string): string[] {
  const words = text.split("\n").map((line) => line.replace(SPACES, " ").trim()).filter(Boolean);
  const first = new Map<string, string>();
  for (const word of words) if (!first.has(word.toLowerCase())) first.set(word.toLowerCase(), word);
  return [...first.values()];
}

/** One line of a box as its keyword, to compare: "CRM  Tools " is "crm tools". */
const asKeyword = (line: string) => line.replace(SPACES, " ").trim().toLowerCase();

/** What a box of keywords still holds once the `sent` ones are added: the lines typed since, just as they were typed,
 *  since the person may still be typing. Blank lines alone are nothing. */
export function leftToAdd(text: string, sent: string): string {
  const added = new Set(sent.split("\n").map(asKeyword).filter(Boolean));
  const left = text.split("\n").filter((line) => !added.has(asKeyword(line))).join("\n");
  return left.trim() ? left : "";
}

/** "Jan 5", with the year only when the day is far enough from today to be read as the wrong one. */
export function dayLabel(day: string, today: string): string {
  const near = Math.abs(daysBetween(today, day)) <= NEAR_DAYS;
  return shortDate(day, near ? day : today);
}

export function matches(p: PlanPiece, f: { q: string; cluster: string }, clusterName: (id: string | null) => string): boolean {
  if (f.cluster && p.cluster_id !== f.cluster) return false;
  const q = f.q.trim().toLowerCase();
  if (!q) return true;
  return [p.keyword, clusterName(p.cluster_id ?? null), ...p.secondary].some((s) => s.toLowerCase().includes(q));
}

const publishedTime = (p: PlanPiece) => (p.published_at ? Date.parse(p.published_at) : null);

/** Newest first; a published piece with no date goes after the dated ones, in board order. */
function byPublished(a: PlanPiece, b: PlanPiece) {
  const [x, y] = [publishedTime(a), publishedTime(b)];
  if (x === y) return byRank(a, b);
  if (x === null) return 1;
  if (y === null) return -1;
  return y - x;
}

export function boardColumns(pieces: PlanPiece[]): { status: PieceStatus; pieces: PlanPiece[] }[] {
  return PIECE_STATUSES.map(({ id }) => ({ status: id, pieces: pieces.filter((p) => p.shown === id).sort(id === "published" ? byPublished : byRank) }));
}

const byVolume = (a: PlanPiece, b: PlanPiece) => (b.volume ?? NO_VOLUME) - (a.volume ?? NO_VOLUME);

/** The day a piece shows: the person's own day when it went live, or else when it's due. */
export const shownDay = (p: PlanPiece) => (p.shown === "published" && p.published_at ? localIsoDay(new Date(p.published_at)) : p.due_date);

/** The first way each heading sorts: the most searched first, the soonest first. */
export const sortsDown = (sort: ListSort) => sort === "volume";

/** Pieces with no value go last both ways, and equal ones stay in board order. */
function listOrder(sort: ListSort, desc: boolean): (a: PlanPiece, b: PlanPiece) => number {
  if (sort === "rank") return byRank;
  const value = sort === "volume" ? (p: PlanPiece) => p.volume : shownDay;
  return (a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x === y) return byRank(a, b);
    if (x === null) return 1;
    if (y === null) return -1;
    return x < y === desc ? 1 : -1;
  };
}

/** The list's groups: clusters in the order given, then pieces in none of them. Empty groups are left out. */
export function listGroups(pieces: PlanPiece[], clusters: { id: string; name: string }[], sort: ListSort, desc = sortsDown(sort)): { id: string; name: string; pieces: PlanPiece[] }[] {
  const order = listOrder(sort, desc);
  const known = new Set(clusters.map((c) => c.id));
  const groupOf = (p: PlanPiece) => (p.cluster_id && known.has(p.cluster_id) ? p.cluster_id : NO_CLUSTER_GROUP.id);
  return [...clusters, NO_CLUSTER_GROUP]
    .map(({ id, name }) => ({ id, name, pieces: pieces.filter((p) => groupOf(p) === id).sort(order) }))
    .filter((g) => g.pieces.length > 0);
}

/** How many of a cluster's pieces are live. */
export function clusterShare(pieces: PlanPiece[], id: string): { live: number; all: number } {
  const own = pieces.filter((p) => p.cluster_id === id);
  return { live: own.filter((p) => p.shown === "published").length, all: own.length };
}

/** Why bulk Write leaves a piece out, in the order the reasons are told. */
const LEFT_OUT = ["already written", "being written", "with a teammate", "with an outline to review", "needing attention"] as const;

function leftOut(p: PlanPiece): (typeof LEFT_OUT)[number] | null {
  if (!p.assignee_id && (p.next?.id === "write" || p.next?.id === "retry")) return null;
  if (p.shown === "published" || p.shown === "ready") return "already written";
  if (p.write.kind === "busy") return "being written";
  if (p.assignee_id) return "with a teammate";
  return p.next?.id === "outline" ? "with an outline to review" : "needing attention";
}

/** The ticked pieces the writer can start, how many it can't, and why: "1 being written, 2 with a teammate". */
export function bulkWrite(ticked: PlanPiece[]): { start: PlanPiece[]; left: number; why: string } {
  const reasons = ticked.map(leftOut);
  const counts = LEFT_OUT.map((why) => ({ why, n: reasons.filter((r) => r === why).length })).filter((c) => c.n);
  return {
    start: ticked.filter((_, i) => reasons[i] === null),
    left: counts.reduce((sum, c) => sum + c.n, 0),
    // One reason covers them all, so its count would only repeat `left`.
    why: counts.length === 1 ? counts[0].why : counts.map((c) => `${c.n} ${c.why}`).join(", "),
  };
}

const CSV_HEAD = ["keyword", "cluster", "job", "stage", "theme", "volume", "difficulty", "status", "due date", "owner", "page url", "now ranks", "also covers"];

/** The plan as a table for a CSV file, with the status each piece shows. */
export function planCsv(pieces: PlanPiece[], name: { cluster(id: string | null): string; owner(p: PlanPiece): string }): { head: string[]; rows: (string | number | null)[][] } {
  const status = (p: PlanPiece) => (p.needs === null ? PIECE_STATUSES.find((s) => s.id === p.shown)!.label : NEEDS_ATTENTION);
  return {
    head: CSV_HEAD,
    rows: pieces.map((p) => [
      p.keyword,
      name.cluster(p.cluster_id ?? null),
      p.action,
      p.stage,
      p.theme,
      p.volume,
      p.difficulty,
      status(p),
      p.due_date,
      name.owner(p),
      p.url ?? p.current_url,
      p.current_rank,
      p.secondary.join("; "),
    ]),
  };
}

const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + WEEK_DAYS - 1) % WEEK_DAYS));

const monthStart = (day: string) => `${day.slice(0, MONTH_PREFIX)}01`;

export type CalendarMode = "month" | "week";

/** The days a calendar shows around `cursor`, as whole weeks from Monday. */
export function gridDays(cursor: string, mode: CalendarMode): string[] {
  const first = mode === "week" ? cursor : monthStart(cursor);
  const last = mode === "week" ? cursor : addDays(monthStart(addDays(first, PAST_A_MONTH)), -1);
  const days: string[] = [];
  for (let monday = mondayOf(first); monday <= last; monday = addDays(monday, WEEK_DAYS))
    for (let i = 0; i < WEEK_DAYS; i++) days.push(addDays(monday, i));
  return days;
}

/** The calendar's days with the pieces due on each, in board order. A published piece stays on the day it was due.
 *  A month's grid has days of the months around it, which are `out`. */
export function dayCells(days: string[], pieces: PlanPiece[], cursor: string, today: string): { day: string; out: boolean; today: boolean; pieces: PlanPiece[] }[] {
  const month = days.length > WEEK_DAYS ? cursor.slice(0, MONTH_PREFIX) : "";
  const byDay = new Map<string, PlanPiece[]>();
  for (const p of [...pieces].sort(byRank)) if (p.due_date) byDay.set(p.due_date, [...(byDay.get(p.due_date) ?? []), p]);
  return days.map((day) => ({ day, out: !day.startsWith(month), today: day === today, pieces: byDay.get(day) ?? [] }));
}

/** Where a calendar opens one month or week later, or earlier: on today when it's in there, or else on the first day. */
export function turnPage(cursor: string, mode: CalendarMode, by: 1 | -1, today: string): string {
  const startOf = mode === "week" ? mondayOf : monthStart;
  const next = startOf(addDays(startOf(cursor), by === -1 ? -1 : mode === "week" ? WEEK_DAYS : PAST_A_MONTH));
  return startOf(today) === next ? today : next;
}

/** Local midnight, which is what `slots` reads and writes. */
function localDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
}

/** The first `count` posting days from `start` that nothing else is on. */
function freeDays(start: string, perWeek: number, count: number, taken: Set<string>): string[] {
  const free: string[] = [];
  // `slots` stops after ten years of weeks, so a very long plan takes more than one run.
  for (let from = start; free.length < count; ) {
    const days = slots(localDay(from), perWeek, count - free.length + taken.size);
    free.push(...days.filter((d) => !taken.has(d)));
    from = addDays(days.at(-1)!, 1);
  }
  return free.slice(0, count);
}

const stageOrder = (p: PlanPiece) => {
  const at = STAGE_ORDER.indexOf(p.stage);
  return at < 0 ? STAGE_ORDER.length : at;
};

/** A date for every undated piece: pages closest to a sale first, then by volume, on days not taken. */
export function autoDates(undated: PlanPiece[], taken: string[], start: string, perWeek: number): { id: string; due_date: string }[] {
  const ordered = [...undated].sort((a, b) => stageOrder(a) - stageOrder(b) || byVolume(a, b));
  const days = freeDays(start, perWeek, ordered.length, new Set(taken));
  return ordered.map((p, i) => ({ id: p.id, due_date: days[i]! }));
}

/** The volume meter: 0 for no number, then 1 to 4. */
export function volumeLevel(v: number | null): 0 | 1 | 2 | 3 | 4 {
  if (v === null) return 0;
  return (1 + VOLUME_STEPS.filter((step) => v >= step).length) as 1 | 2 | 3 | 4;
}

export function difficultyWord(kd: number): "Easy" | "Medium" | "Hard" | "Very hard" {
  if (kd < MEDIUM_KD) return "Easy";
  if (kd < HARD_KD) return "Medium";
  return kd < VERY_HARD_KD ? "Hard" : "Very hard";
}

/** How many pieces a piece's searches are drawn beside, itself included. */
const PEERS = 5;

/** The most searched pieces of a piece's cluster, most first, always with the piece itself. Empty when it has no volume. */
export function volumePeers(p: PlanPiece, pieces: PlanPiece[]): PlanPiece[] {
  if (p.volume === null) return [];
  const others = pieces.filter((x) => x.id !== p.id && x.volume !== null && p.cluster_id && x.cluster_id === p.cluster_id).sort(byVolume);
  return [p, ...others.slice(0, PEERS - 1)].sort(byVolume);
}
