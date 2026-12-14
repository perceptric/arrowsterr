// Puts the agent's chosen images and notes into the latest copy of an article, found by heading. Pure.
// The article may have changed since the run read it, so a part is found by its text, not its position.
import type { PmNode } from "../docHtml.ts";
import { docParts, INTRO_LEVEL } from "./parts.ts";
import type { Part, PartRef, Placement, VisualNote } from "./types.ts";

const UNPLACED_NOTE = "Visuals to place: these didn't match a heading, or had no room there away from another image.";
const HEADING_SKIP = 1; // a heading block comes before its part's body

const isHeadingPart = (p: Part) => p.level !== INTRO_LEVEL;
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const samePath = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => sameText(t, b[i]));
const distance = (p: Part, ref: PartRef) => Math.abs(p.index - ref.index);
/** Of several parts, the one nearest the ref's position: its own when no heading was added or removed above it. */
const nearest = (parts: Part[], ref: PartRef) => parts.reduce((best, p) => (distance(p, ref) < distance(best, ref) ? p : best));

/**
 * The part a ref points at. By text: the same level first, then any level. When several headings have that text (the
 * "Overview" under each tool), the one under the same headings, then the nearest by position. With no heading of that
 * text, the same position, if no heading was added or removed.
 */
export function findPart(parts: Part[], ref: PartRef, headingCount: number): Part | null {
  if (ref.level === INTRO_LEVEL) return parts.find((p) => p.level === INTRO_LEVEL) ?? null;
  const headings = parts.filter(isHeadingPart);
  const named = headings.filter((p) => sameText(p.text, ref.text));
  const sameLevel = named.filter((p) => p.level === ref.level);
  const pool = sameLevel.length ? sameLevel : named;
  if (pool.length) {
    const under = pool.filter((p) => samePath(p.parents, ref.parents));
    return nearest(under.length ? under : pool, ref);
  }
  return headings.length === headingCount ? (headings.find((p) => p.index === ref.index) ?? null) : null;
}

/**
 * The parts a run's tools work on: the ones the map named when the run started, so a part id means the same part for
 * the whole run, each with its text and visuals from the latest copy of the article. A part that is gone has none.
 */
export function liveParts(refs: PartRef[], doc: PmNode, headingCount: number): Part[] {
  const now = docParts(doc);
  return refs.map((ref) => {
    const part = findPart(now, ref, headingCount);
    return part ? { ...part, ...ref } : { ...ref, start: -1, end: -1, words: 0, links: [], visuals: [], seen: [], body: "" };
  });
}

function plain(n: PmNode): string {
  if (n.type === "text") return n.text ?? "";
  return (n.content ?? []).map(plain).join(n.type === "paragraph" ? "" : "\n");
}

const VISUAL_NOTE = "visual";

/** A note the visual agent leaves for a person. The note node holds inline text (writerNodes.ts Note: content "inline*"). */
export const noteNode = (text: string): PmNode => ({ type: "note", attrs: { kind: VISUAL_NOTE }, content: [{ type: "text", text }] });

/** A visual note's text, or null for any other block. */
export const visualNoteText = (b: PmNode): string | null =>
  b.type === "note" && b.attrs?.kind === VISUAL_NOTE ? (b.content ?? []).map((t) => t.text ?? "").join("").trim() : null;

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

function visualIds(n: PmNode): string[] {
  const own = n.type === "image" && typeof n.attrs?.visualId === "string" ? [n.attrs.visualId] : [];
  return [...own, ...(n.content ?? []).flatMap(visualIds)];
}

/** The numbers from `from` up to, not including, `to`. */
const range = (from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => from + i);
const bodyStartOf = (part: Part) => part.start + (isHeadingPart(part) ? HEADING_SKIP : 0);
const isImage = (b: PmNode | undefined) => b?.type === "image";

/** The top-level index `where` asks for: right under the heading, after the paragraph with the words, or the part's end. */
function wantedIndex(blocks: PmNode[], part: Part, where: Placement["where"]): number {
  const bodyStart = bodyStartOf(part);
  if (where.at === "top") return bodyStart;
  if (where.at === "end") return part.end;
  const words = where.words.toLowerCase();
  const hit = range(bodyStart, part.end).find((i) => blocks[i].type === "paragraph" && plain(blocks[i]).toLowerCase().includes(words));
  return hit === undefined ? part.end : hit + 1;
}

/**
 * The top-level index to insert at, so the image comes before the block at that index. Never two images in a row: when
 * an image is next to the spot asked for, the nearest spot further down the part with no image on either side, else
 * the nearest one above it. Null when the part has no such spot.
 */
function insertIndex(blocks: PmNode[], part: Part, where: Placement["where"]): number | null {
  const at = wantedIndex(blocks, part, where);
  const free = (i: number) => !isImage(blocks[i - 1]) && !isImage(blocks[i]);
  return range(at, part.end + 1).find(free) ?? range(bodyStartOf(part), at).reverse().find(free) ?? null;
}

/**
 * Puts placements and notes into a copy of the doc. A placement whose part is gone, or whose part has no spot away from
 * another image, goes at the end under a note; nothing is dropped.
 */
export function applyVisuals(
  doc: PmNode,
  placements: Placement[],
  notes: VisualNote[],
  headingCount: number,
): { doc: PmNode; placed: number; unplaced: number } {
  const next: PmNode = structuredClone(doc);
  const blocks = (next.content ??= []);
  const have = new Set(visualIds(next));
  const lost: PmNode[] = [];
  const imagesLost: PmNode[] = [];

  notes.forEach((n) => {
    const part = findPart(docParts(next), n.part, headingCount);
    if (part) blocks.splice(bodyStartOf(part), 0, noteNode(n.text));
    else lost.push(noteNode(n.text));
  });
  const fresh = placements.filter((pl, i) => !have.has(pl.visual.id) && placements.findIndex((x) => x.visual.id === pl.visual.id) === i);
  fresh.forEach((pl) => {
    const part = findPart(docParts(next), pl.part, headingCount);
    const at = part && insertIndex(blocks, part, pl.where);
    if (typeof at === "number") blocks.splice(at, 0, imageNode(pl));
    else imagesLost.push(imageNode(pl));
  });
  blocks.push(...lost, ...(imagesLost.length ? [noteNode(UNPLACED_NOTE)] : []), ...imagesLost);
  return { doc: next, placed: fresh.length - imagesLost.length, unplaced: imagesLost.length };
}
