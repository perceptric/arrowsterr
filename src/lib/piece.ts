// The rules for one piece of the content plan (docs/content-plan-rebuild.md, section 1): the status it shows,
// whether it needs attention, its next step and where it can be dragged. Every plan screen reads them here. Pure.

import type { WriteState } from "./writeFlow.ts";

export type PieceStatus = "planned" | "writing" | "ready" | "published";

export const PIECE_STATUSES: { id: PieceStatus; label: string }[] = [
  { id: "planned", label: "Planned" },
  { id: "writing", label: "Writing" },
  { id: "ready", label: "Ready" },
  { id: "published", label: "Published" },
];

/** The words for a piece that is blocked or whose draft stopped. */
export const NEEDS_ATTENTION = "Needs attention";

export type PieceLike = { status: string; url: string | null; task_status: string; assignee_id: string | null; assigned_zippie: boolean; blocked_note: string | null };

/** A status as words alone can say it: the four a piece shows, plus a blocked one. */
export const PLAN_WORDS = [...PIECE_STATUSES.map((s) => s.id), "needs_attention"] as const;
export type PlanWord = (typeof PLAN_WORDS)[number];

export type StatusChange = { status: string; task_status?: string } | { task_status: "blocked" };

export type PieceAction = { id: "write" | "outline" | "ready" | "publish" | "link" | "retry" | "resolve"; label: string };

const STORED = { planned: "planned", writing: "writing", ready: "review", published: "published" } as const;
// The task_status that goes with each stored status, as in task_of_status (supabase/117_one_status.sql).
const TASK_OF = { planned: "todo", writing: "doing", review: "review", published: "done" } as const;

// The new, stored and task words for a status. A Map, so a word such as "constructor" reads as nothing.
const WORDS = new Map<string, PieceStatus | "attention">([
  ["planned", "planned"], ["brief", "planned"], ["todo", "planned"],
  ["writing", "writing"], ["doing", "writing"],
  ["ready", "ready"], ["review", "ready"],
  ["published", "published"], ["done", "published"],
  ["attention", "attention"], ["needs_attention", "attention"], ["blocked", "attention"],
]);

export function pieceStatus(p: PieceLike, w: WriteState): PieceStatus {
  if (p.status === "published") return "published";
  if (w.kind === "busy") return "writing";
  // A finished doc with no teammate on it came from Zippie, an upload or your AI, so it's ready whatever is stored.
  if (w.kind === "publish" && !p.assignee_id) return "ready";
  const stored = WORDS.get(p.status);
  return stored && stored !== "attention" ? stored : "planned";
}

/** Whether Zippie's draft stopped and can be tried again. Once a teammate has the piece, that draft no longer counts. */
export const writerStopped = (p: PieceLike, w: WriteState) => w.kind === "retry" && p.assignee_id === null;

/** Why the piece needs attention, or null when it doesn't. */
export function attention(p: PieceLike, w: WriteState): string | null {
  if (p.status === "published") return null;
  if (w.kind === "retry" && writerStopped(p, w)) return w.error;
  return p.task_status === "blocked" ? p.blocked_note || "This piece is blocked." : null;
}

/** The piece's one next step, or null when there is nothing to do. */
export function nextAction(p: PieceLike, w: WriteState): PieceAction | null {
  if (attention(p, w) !== null) return writerStopped(p, w) ? { id: "retry", label: "Try again" } : { id: "resolve", label: "Mark fixed" };
  if (w.kind === "busy") return null;
  const status = pieceStatus(p, w);
  if (status === "published") return null;
  if (status === "ready") return w.kind === "publish" ? { id: "publish", label: "Publish" } : { id: "link", label: "Add live link" };
  if (w.kind === "review") return { id: "outline", label: "Review outline" };
  if (status === "writing" && p.assignee_id) return { id: "ready", label: "Mark ready" };
  return { id: "write", label: "Write" };
}

/** Whether the piece can be dropped on a column. Its own column counts, so cards can be reordered. */
export function canMove(p: PieceLike, w: WriteState, to: PieceStatus): boolean {
  const from = pieceStatus(p, w);
  // Only publishing puts a piece in Published or takes it out.
  if (from === "published" || to === "published") return false;
  if (from === to) return true;
  if (w.kind === "busy") return false;
  // A teammate moves their piece freely. Zippie's pieces move by themselves, apart from starting one.
  return p.assignee_id !== null || (from === "planned" && to === "writing");
}

export const storedStatus = (s: PieceStatus) => STORED[s];

export const readStatus = (word: string): PieceStatus | "attention" | null => WORDS.get(word) ?? null;

/** The column a status word writes. "done" used to mean approved, so it asks for Ready and never marks a piece live. */
export function statusChange(word: string): StatusChange | null {
  const status = word === "done" ? "ready" : readStatus(word);
  if (status === null) return null;
  return status === "attention" ? { task_status: "blocked" } : { status: storedStatus(status) };
}

/** statusChange for one piece. A blocked piece asked for the status it already stores also gets the matching
 *  task_status: the database trigger sees no change in status, so this is what clears the block. */
export function statusUpdate(word: string, piece: { status: string; task_status: string }): StatusChange | null {
  const change = statusChange(word);
  if (!change || !("status" in change) || piece.task_status !== "blocked" || change.status !== piece.status) return change;
  return { ...change, task_status: TASK_OF[change.status as keyof typeof TASK_OF] };
}

/** The word for a stored piece when its writer state isn't at hand. */
export function planWord(p: { status: string; task_status: string }): PlanWord {
  if (p.status === "published") return "published";
  if (p.task_status === "blocked") return "needs_attention";
  const stored = WORDS.get(p.status);
  return stored && stored !== "attention" ? stored : "planned";
}

/** The stored rows that planWord reads as this word, for a query. blocked null takes both. */
export function planQuery(word: PlanWord): { statuses: string[]; blocked: boolean | null } {
  const open = ["planned", "brief", "writing", "review"];
  if (word === "published") return { statuses: ["published"], blocked: null };
  if (word === "needs_attention") return { statuses: open, blocked: true };
  return { statuses: open.filter((s) => planWord({ status: s, task_status: "todo" }) === word), blocked: false };
}

/** A task_status, as the piece's history stores it, in the words people read. */
export function taskWord(task: string): string {
  const status = readStatus(task);
  if (status === "attention") return NEEDS_ATTENTION;
  return PIECE_STATUSES.find((s) => s.id === status)?.label ?? PIECE_STATUSES[0].label;
}

/** What the writer does at each step apart from the sections, which are counted. */
const DOING = new Map([
  ["starting", "starting"],
  ["research", "researching"],
  ["outline", "outlining"],
  ["style", "editing"],
  ["check", "checking facts"],
  ["images", "adding images"],
  ["modules", "adding blocks"],
  ["save", "saving the draft"],
  ["done", "saving the draft"],
  ["visuals", "adding visuals"],
]);

/** What `owner` is doing with the draft now, and how many of its parts are written. */
export function writingLine(owner: string, headings: string[], sections: unknown[], step: string): { line: string; at: number; total: number } {
  const total = headings.length;
  const at = Math.min(sections.filter(Boolean).length, total);
  const doing = DOING.get(step) ?? (total && step === "sections" ? `writing part ${Math.min(at + 1, total)} of ${total}` : "writing");
  return { line: `${owner} is ${doing}`, at, total };
}

/** An address a link may open: http or https only, or null. */
export function webAddress(text: string | null): string | null {
  const address = text?.trim() ?? "";
  return URL.canParse(address) && ["http:", "https:"].includes(new URL(address).protocol) ? address : null;
}
