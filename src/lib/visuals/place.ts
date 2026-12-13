// Puts the agent's chosen images and notes into the latest copy of an article, found by heading. Pure.
// The article may have changed since the run read it, so a part is found by its text, not its position.
import type { PmNode } from "../docHtml.ts";
import { docParts } from "./parts.ts";
import type { Part, PartRef, Placement, VisualNote } from "./types.ts";

const UNPLACED_NOTE = "Visuals to place: these didn't match a heading.";
const INTRO_LEVEL = 0;
const HEADING_SKIP = 1; // a heading block comes before its part's body

const isHeadingPart = (p: Part) => p.level !== INTRO_LEVEL;
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The part a ref points at: same level and text, then same text at any level, then (if no heading was added or removed) the same position. */
export function findPart(parts: Part[], ref: PartRef, headingCount: number): Part | null {
  if (ref.level === INTRO_LEVEL) return parts.find((p) => p.level === INTRO_LEVEL) ?? null;
  const headings = parts.filter(isHeadingPart);
  return (
    headings.find((p) => p.level === ref.level && sameText(p.text, ref.text)) ??
    headings.find((p) => sameText(p.text, ref.text)) ??
    (headings.length === headingCount ? headings.find((p) => p.index === ref.index) : undefined) ??
    null
  );
}

function plain(n: PmNode): string {
  if (n.type === "text") return n.text ?? "";
  return (n.content ?? []).map(plain).join(n.type === "paragraph" ? "" : "\n");
}

const noteNode = (text: string): PmNode => ({
  type: "note",
  attrs: { kind: "visual" },
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

const imageNode = (pl: Placement): PmNode => ({
  type: "image",
  attrs: {
    src: pl.visual.src,
    alt: pl.alt,
    title: pl.caption,
    caption: pl.caption,
    visualId: pl.visual.id,
    width: pl.visual.width,
    height: pl.visual.height,
  },
});

function visualIds(n: PmNode, out: Set<string>) {
  if (n.type === "image" && typeof n.attrs?.visualId === "string") out.add(n.attrs.visualId);
  for (const k of n.content ?? []) visualIds(k, out);
}

/** The top-level index to insert at, so the image comes before the block at that index. */
function insertIndex(blocks: PmNode[], part: Part, where: Placement["where"]): number {
  const bodyStart = part.start + (isHeadingPart(part) ? HEADING_SKIP : 0);
  let at = part.end;
  if (where.at === "top") at = bodyStart;
  if (where.at === "after") {
    const words = where.words.toLowerCase();
    for (let i = bodyStart; i < part.end; i++) {
      if (blocks[i].type === "paragraph" && plain(blocks[i]).toLowerCase().includes(words)) {
        at = i + HEADING_SKIP;
        break;
      }
    }
  }
  while (at < part.end && blocks[at].type === "image") at += HEADING_SKIP;
  if (blocks[at - HEADING_SKIP]?.type !== "image" || at <= bodyStart) return at;
  // Never two images in a row: move this one past the next paragraph.
  for (let i = at; i < part.end; i++) if (blocks[i].type === "paragraph") return i + HEADING_SKIP;
  return part.end;
}

/** Puts placements and notes into a copy of the doc. A placement whose part is gone goes at the end under a note; nothing is dropped. */
export function applyVisuals(
  doc: PmNode,
  placements: Placement[],
  notes: VisualNote[],
  headingCount: number,
): { doc: PmNode; placed: number; unplaced: number } {
  const next: PmNode = structuredClone(doc);
  const blocks = (next.content ??= []);
  const have = new Set<string>();
  visualIds(next, have);
  const lost: PmNode[] = [];
  let placed = 0;

  for (const n of notes) {
    const part = findPart(docParts(next), n.part, headingCount);
    if (!part) lost.push(noteNode(n.text));
    else blocks.splice(part.start + (isHeadingPart(part) ? HEADING_SKIP : 0), 0, noteNode(n.text));
  }
  const imagesLost: PmNode[] = [];
  for (const pl of placements) {
    if (have.has(pl.visual.id)) continue;
    have.add(pl.visual.id);
    const part = findPart(docParts(next), pl.part, headingCount);
    if (!part) {
      imagesLost.push(imageNode(pl));
      continue;
    }
    blocks.splice(insertIndex(blocks, part, pl.where), 0, imageNode(pl));
    placed++;
  }
  const rest = [...lost, ...(imagesLost.length ? [noteNode(UNPLACED_NOTE)] : []), ...imagesLost];
  blocks.push(...rest);
  return { doc: next, placed, unplaced: imagesLost.length };
}
