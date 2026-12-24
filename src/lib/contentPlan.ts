// The Content plan (supabase/109_content_projects.sql): every Calendar piece as a task with a status, an assignee (a
// teammate or Zippie), dates and a board rank. These helpers are pure, so the page and the tests share them.

import type { CalendarItem } from "./db";
import { taskWord } from "./piece.ts";
import { rankBetween } from "./rank.ts";

export type TaskStatus = "todo" | "doing" | "review" | "blocked" | "done";
export type Priority = "high" | "medium" | "low";
export type PlanView = "board" | "table" | "timeline";
export type GroupBy = "status" | "cluster" | "assignee";

/** A Calendar piece with its task fields (109), and the cover, publish date and custom values the plan shows. */
export type PlanItem = CalendarItem & {
  task_status: TaskStatus;
  assignee_id: string | null;
  assigned_zippie: boolean;
  reviewer_id: string | null;
  start_date: string | null;
  priority: Priority | null;
  labels: string[];
  waits_on: string | null;
  rank: string;
  blocked_note: string | null;
  approved_at: string | null;
  approved_by: string | null;
  rev: number;
  task_at: string | null;
  published_at: string | null;
  extra: Record<string, string | number | null>;
};

export const STATUSES: { id: TaskStatus; label: string; tone: "muted" | "brand" | "warn" | "neg" | "pos" }[] = [
  { id: "todo", label: "To do", tone: "muted" },
  { id: "doing", label: "In progress", tone: "brand" },
  { id: "review", label: "In review", tone: "warn" },
  { id: "blocked", label: "Blocked", tone: "neg" },
  { id: "done", label: "Done", tone: "pos" },
];
export const statusInfo = (s: TaskStatus) => STATUSES.find((x) => x.id === s) ?? STATUSES[0];

export const PRIORITIES: { id: Priority; label: string }[] = [
  { id: "high", label: "High" },
  { id: "medium", label: "Medium" },
  { id: "low", label: "Low" },
];
const PRIORITY_ORDER: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
const NO_PRIORITY = PRIORITIES.length;

export const ZIPPIE = "zippie";
/** Who a piece is assigned to: a user id, "zippie", or "" for nobody. */
export const assigneeKey = (i: Pick<PlanItem, "assignee_id" | "assigned_zippie">) => (i.assigned_zippie ? ZIPPIE : (i.assignee_id ?? ""));

/** A teammate's short name from their email: "dana.lee@x.com" is "Dana Lee". */
export function memberName(email: string | null | undefined): string {
  if (!email) return "Teammate";
  const local = email.split("@")[0] ?? email;
  // Splits on dots, dashes and underscores: "dana.lee" is "dana" and "lee"; "dana" stays one word. https://regex101.com/?regex=%5B._-%5D%2B&testString=dana.lee
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase() + w.slice(1))
    .join(" ");
}
const AVATAR_LETTERS = 2;
/** Two letters for an avatar. */
export const initials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, AVATAR_LETTERS)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

/** Fill the fields a read can leave out, for rows read before their migrations ran. */
export function asPlanItem(row: CalendarItem & Partial<PlanItem>): PlanItem {
  return {
    ...row,
    task_status: row.task_status ?? (row.status === "published" ? "done" : "todo"),
    assignee_id: row.assignee_id ?? null,
    assigned_zippie: row.assigned_zippie ?? false,
    reviewer_id: row.reviewer_id ?? null,
    start_date: row.start_date ?? null,
    priority: row.priority ?? null,
    labels: row.labels ?? [],
    waits_on: row.waits_on ?? null,
    rank: row.rank ?? "a0",
    blocked_note: row.blocked_note ?? null,
    approved_at: row.approved_at ?? null,
    approved_by: row.approved_by ?? null,
    rev: row.rev ?? 0,
    task_at: row.task_at ?? null,
    published_at: row.published_at ?? null,
    extra: row.extra ?? {},
  };
}

// ─────────────── filters ───────────────

export type PlanFilter = { q: string; cluster: string; assignee: string; status: TaskStatus | "" };
export const NO_FILTER: PlanFilter = { q: "", cluster: "", assignee: "", status: "" };
/** The cluster filter's value for pieces in no cluster. */
export const NO_CLUSTER = "none";

export function filterItems(items: PlanItem[], f: PlanFilter): PlanItem[] {
  const q = f.q.trim().toLowerCase();
  return items.filter((i) => {
    if (q && !i.keyword.toLowerCase().includes(q) && !i.labels.some((l) => l.toLowerCase().includes(q))) return false;
    if (f.cluster && (f.cluster === NO_CLUSTER ? Boolean(i.cluster_id) : i.cluster_id !== f.cluster)) return false;
    if (f.assignee && assigneeKey(i) !== f.assignee) return false;
    if (f.status && i.task_status !== f.status) return false;
    return true;
  });
}
export const filterCount = (f: PlanFilter) => [f.cluster, f.assignee, f.status].filter(Boolean).length;

// ─────────────── order and groups ───────────────

/** Board order: rank, then due date, then name. */
export function byRank(a: PlanItem, b: PlanItem) {
  if (a.rank === b.rank) return byDue(a, b);
  return a.rank < b.rank ? -1 : 1;
}
/** Soonest due first; pieces with no date last. */
export function byDue(a: PlanItem, b: PlanItem) {
  if (a.due_date !== b.due_date) {
    if (!a.due_date) return 1;
    if (!b.due_date) return -1;
    return a.due_date < b.due_date ? -1 : 1;
  }
  return a.keyword.localeCompare(b.keyword);
}
export const byPriority = (a: PlanItem, b: PlanItem) => (a.priority ? PRIORITY_ORDER[a.priority] : NO_PRIORITY) - (b.priority ? PRIORITY_ORDER[b.priority] : NO_PRIORITY) || byDue(a, b);

export type Group = { id: string; label: string; items: PlanItem[] };

/** Pieces in groups, in a fixed order: statuses in board order, clusters by name with "No cluster" last. */
export function groupItems(items: PlanItem[], by: GroupBy, names: { clusters: Map<string, string>; people: Map<string, string> }): Group[] {
  if (by === "status") return STATUSES.map((s) => ({ id: s.id, label: s.label, items: items.filter((i) => i.task_status === s.id).sort(byRank) }));
  const key = by === "cluster" ? (i: PlanItem) => i.cluster_id ?? "" : assigneeKey;
  const label = (id: string) => {
    if (!id) return by === "cluster" ? "No cluster" : "Nobody";
    if (by === "cluster") return names.clusters.get(id) ?? "Cluster";
    if (id === ZIPPIE) return "Zippie";
    return names.people.get(id) ?? "Teammate";
  };
  // Named groups by name, the empty group ("No cluster", "Nobody") last.
  const order = (a: Group, b: Group) => Number(a.id === "") - Number(b.id === "") || a.label.localeCompare(b.label);
  const map = new Map<string, PlanItem[]>();
  items.forEach((i) => map.set(key(i), [...(map.get(key(i)) ?? []), i]));
  return [...map.entries()]
    .map(([id, list]) => ({ id, label: label(id), items: list.sort(byDue) }))
    .sort(order);
}

/** The rank for a card dropped at `index` in a column (the column's cards without the moved one, in board order). */
export function rankAt(column: PlanItem[], index: number): string {
  const before = column[index - 1]?.rank ?? null;
  const after = column[index]?.rank ?? null;
  try {
    return rankBetween(before, after);
  } catch {
    // Two cards share a rank (both still at the default): go after the one before.
    return rankBetween(before, null);
  }
}

// ─────────────── dates ───────────────

const SECOND_MS = 1000;
const MINUTE_S = 60;
const HOUR_S = 3600;
const DAY_S = 86_400;
const DAY_MS = DAY_S * SECOND_MS;
const WEEK_DAYS = 7;
const ISO_DAY_LENGTH = 10;
const YEAR_LENGTH = 4;
/** The timeline shows at most this many weeks before today. */
const PAST_WEEKS = 2;
/** A piece with only a due date starts this many days before it on the timeline. */
export const DEFAULT_SPAN_DAYS = 7;

/** The UTC day of a moment. */
export const isoDay = (d: Date) => d.toISOString().slice(0, ISO_DAY_LENGTH);
const twoDigits = (n: number) => String(n).padStart(2, "0");
/** The day it is at a moment for the person looking, in their own time zone. */
export const localIsoDay = (d: Date) => `${d.getFullYear()}-${twoDigits(d.getMonth() + 1)}-${twoDigits(d.getDate())}`;
export const addDays = (day: string, n: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS));
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

/** True when a piece is past its due date and not done. */
export const isLate = (i: Pick<PlanItem, "due_date" | "task_status">, today: string) => Boolean(i.due_date && i.due_date < today && i.task_status !== "done");

/** "Dec 18", with the year only when it isn't this one. */
export function shortDate(day: string | null, today: string): string {
  if (!day) return "";
  const d = new Date(`${day}T00:00:00Z`);
  const sameYear = day.slice(0, YEAR_LENGTH) === today.slice(0, YEAR_LENGTH);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: sameYear ? undefined : "numeric", timeZone: "UTC" });
}

/** A piece's bar on the timeline: its start and end day. Null with no due date. */
export function span(i: Pick<PlanItem, "start_date" | "due_date">): { from: string; to: string } | null {
  if (!i.due_date) return null;
  const from = i.start_date && i.start_date <= i.due_date ? i.start_date : addDays(i.due_date, -DEFAULT_SPAN_DAYS);
  return { from, to: i.due_date };
}

/** The days the timeline shows: from the Monday before the earliest start (or this week) for `weeks` weeks. */
export function timelineRange(items: Pick<PlanItem, "start_date" | "due_date">[], today: string, weeks: number): { from: string; days: number } {
  const starts = items.map(span).filter((s): s is { from: string; to: string } => Boolean(s));
  const earliest = starts.reduce((m, s) => (s.from < m ? s.from : m), today);
  const floor = addDays(today, -WEEK_DAYS * PAST_WEEKS);
  const first = earliest < floor ? floor : earliest;
  const sunday = new Date(`${first}T00:00:00Z`).getUTCDay();
  const weekday = (sunday + WEEK_DAYS - 1) % WEEK_DAYS; // Monday is 0
  return { from: addDays(first, -weekday), days: weeks * WEEK_DAYS };
}

// ─────────────── history ───────────────

export type Activity = { id: number; item_id: string; actor_id: string | null; kind: string; detail: Record<string, unknown>; at: string };

/** One line of a piece's history, as words. */
export function activityText(a: Activity, who: (id: string | null) => string): string {
  const d = a.detail as Record<string, string | null | undefined>;
  const actor = a.actor_id ? who(a.actor_id) : "Zippie";
  if (a.kind === "created") return `${actor} added this piece`;
  if (a.kind === "status") return `${actor} moved it to ${taskWord(d.to ?? "todo")}`;
  if (a.kind === "assignee" && d.zippie) return `${actor} assigned it to Zippie`;
  if (a.kind === "assignee") return d.to ? `${actor} assigned it to ${who(d.to)}` : `${actor} removed the assignee`;
  if (a.kind === "due") return d.to ? `${actor} set the due date to ${dueText(d.to)}` : `${actor} removed the due date`;
  if (a.kind === "approved") return `${actor} approved it`;
  return `${actor} changed it`;
}

const dueText = (day: string) => new Date(`${day.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/** "3m", "2h", "4d" ago. */
export function ago(at: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(at)) / SECOND_MS));
  if (s < MINUTE_S) return "now";
  if (s < HOUR_S) return `${Math.floor(s / MINUTE_S)}m`;
  if (s < DAY_S) return `${Math.floor(s / HOUR_S)}h`;
  return `${Math.floor(s / DAY_S)}d`;
}

// Spaces, dots and dashes, to compare "@dana-lee" with "Dana Lee": matches " " and "."; rejects "a". https://regex101.com/?regex=%5B%5Cs.-%5D%2B&testString=dana.lee
const SPACES_DOTS_DASHES = /[\s.-]+/g;

/** The ids of teammates named with @ in a comment: "@dana" matches dana.lee@x.com by the start of the name. */
export function mentionsIn(body: string, people: { id: string; name: string }[]): { ids: string[]; zippie: boolean } {
  // An @ tag at the start or after a space: matches "@dana" in "hi @dana"; rejects "dana@x.com". https://regex101.com/?regex=(%3F%3A%5E%7C%5Cs)%40(%5Ba-z%5D%5B%5Cw.-%5D*)&testString=hi%20%40dana
  const tags = [...body.matchAll(/(?:^|\s)@([a-z][\w.-]*)/gi)].map((m) => m[1]!.toLowerCase());
  const flat = (s: string) => s.toLowerCase().replace(SPACES_DOTS_DASHES, "");
  const ids = people.filter((p) => tags.some((t) => flat(p.name).startsWith(flat(t)))).map((p) => p.id);
  return { ids: [...new Set(ids)], zippie: tags.includes("zippie") };
}
