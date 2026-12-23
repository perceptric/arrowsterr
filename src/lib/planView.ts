// What the Content plan's Board, List and Calendar show (docs/content-plan-rebuild.md, section 2): columns, groups,
// sorting, calendar days and auto dates. Pure.

import { addDays, byDue, byRank, daysBetween, shortDate, type PlanItem } from "./contentPlan.ts";
import { attention, nextAction, PIECE_STATUSES, pieceStatus, type PieceAction, type PieceStatus } from "./piece.ts";
import { slots } from "./research.ts";
import type { WriteState } from "./writeFlow.ts";

/** How far a draft is: the sections it will have, and how many are written. */
/** The most H2s an outline can hold: MAX_H2S in writerBrief.ts, which is too big to load in the browser for a number. */
export const OUTLINE_PARTS = 30;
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

const SORTS: Record<ListSort, (a: PlanPiece, b: PlanPiece) => number> = {
  rank: byRank,
  volume: (a, b) => byVolume(a, b) || byRank(a, b),
  due: byDue,
};

/** The list's groups: clusters in the order given, then pieces in none of them. Empty groups are left out. */
export function listGroups(pieces: PlanPiece[], clusters: { id: string; name: string }[], sort: ListSort): { id: string; name: string; pieces: PlanPiece[] }[] {
  const known = new Set(clusters.map((c) => c.id));
  const groupOf = (p: PlanPiece) => (p.cluster_id && known.has(p.cluster_id) ? p.cluster_id : NO_CLUSTER_GROUP.id);
  return [...clusters, NO_CLUSTER_GROUP]
    .map(({ id, name }) => ({ id, name, pieces: pieces.filter((p) => groupOf(p) === id).sort(SORTS[sort]) }))
    .filter((g) => g.pieces.length > 0);
}

/** How many of a cluster's pieces are live. */
export function clusterShare(pieces: PlanPiece[], id: string): { live: number; all: number } {
  const own = pieces.filter((p) => p.cluster_id === id);
  return { live: own.filter((p) => p.shown === "published").length, all: own.length };
}

const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + WEEK_DAYS - 1) % WEEK_DAYS));

/** The days a calendar shows around `cursor`, as whole weeks from Monday. */
export function gridDays(cursor: string, mode: "month" | "week"): string[] {
  const first = mode === "week" ? cursor : `${cursor.slice(0, MONTH_PREFIX)}01`;
  const last = mode === "week" ? cursor : addDays(`${addDays(first, PAST_A_MONTH).slice(0, MONTH_PREFIX)}01`, -1);
  const days: string[] = [];
  for (let monday = mondayOf(first); monday <= last; monday = addDays(monday, WEEK_DAYS))
    for (let i = 0; i < WEEK_DAYS; i++) days.push(addDays(monday, i));
  return days;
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
