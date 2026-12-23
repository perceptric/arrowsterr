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

export type PieceLike = { status: string; url: string | null; task_status: string; assignee_id: string | null; assigned_zippie: boolean; blocked_note: string | null };

export type PieceAction = { id: "write" | "outline" | "ready" | "publish" | "link" | "retry" | "resolve"; label: string };

const STORED = { planned: "planned", writing: "writing", ready: "review", published: "published" } as const;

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

/** Why the piece needs attention, or null when it doesn't. */
export function attention(p: PieceLike, w: WriteState): string | null {
  if (p.status === "published") return null;
  if (w.kind === "retry") return w.error;
  return p.task_status === "blocked" ? p.blocked_note || "This piece is blocked." : null;
}

/** The piece's one next step, or null when there is nothing to do. */
export function nextAction(p: PieceLike, w: WriteState): PieceAction | null {
  if (attention(p, w) !== null) return w.kind === "retry" ? { id: "retry", label: "Try again" } : { id: "resolve", label: "Mark fixed" };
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
