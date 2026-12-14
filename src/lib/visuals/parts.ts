// Splits an article (ProseMirror JSON) into parts and writes the text map the visual agent reads.
// A part starts at every H2, H3 and H4; blocks before the first one are the intro. Pure.
import { docWords } from "../articleGrid.ts";
import type { PmNode } from "../docHtml.ts";
import { domainOf } from "../sources.ts";
import type { Part, PartRef, SeenImage } from "./types.ts";

export const PART_CHARS = 1500;
export const MAP_CHARS = 60_000;

const INTRO_TEXT = "intro";
const H2 = 2;
const H3 = 3;
const H4 = 4;
const CUT_MARK = (id: string) => `[cut: read_part ${id}]`;

export const INTRO_LEVEL = 0;
/** The levels a part can have: the intro, then the headings that start a part. */
export const PART_LEVELS = [INTRO_LEVEL, H2, H3, H4] as const;
export type PartLevel = (typeof PART_LEVELS)[number];

/** The level of a heading that starts a part, or the intro's level for any other block. */
const headingLevel = (n: PmNode): PartLevel => {
  if (n.type !== "heading") return INTRO_LEVEL;
  const level = Number(n.attrs?.level);
  return PART_LEVELS.find((l) => l !== INTRO_LEVEL && l === level) ?? INTRO_LEVEL;
};

/** The plain text of a node: text runs joined, blocks on their own lines. */
function plain(n: PmNode): string {
  if (n.type === "text") return n.text ?? "";
  const kids = n.content ?? [];
  const inline = kids.every((k) => k.type === "text" || k.type === "hardBreak");
  if (inline) return kids.map((k) => (k.type === "hardBreak" ? "\n" : (k.text ?? ""))).join("");
  return kids.map(plain).filter(Boolean).join("\n");
}

const text = (v: unknown) => (typeof v === "string" ? v : "");

/** The link hosts and the images (address, alt, caption) in a node and everything inside it, in order. */
function found(n: PmNode): { hosts: string[]; images: SeenImage[] } {
  const hosts = (n.marks ?? []).filter((m) => m.type === "link").map((m) => domainOf(String(m.attrs?.href ?? "")));
  const images: SeenImage[] =
    n.type === "image" && typeof n.attrs?.src === "string" ? [{ src: n.attrs.src, alt: text(n.attrs.alt), caption: text(n.attrs.caption) }] : [];
  const inner = (n.content ?? []).map(found);
  return { hosts: [...hosts, ...inner.flatMap((x) => x.hosts)].filter(Boolean), images: [...images, ...inner.flatMap((x) => x.images)] };
}

type Head = Pick<Part, "level" | "text" | "index" | "parents" | "start">;

function build(blocks: PmNode[], id: string, head: Head, end: number): Part {
  const all = blocks.map(found);
  const body = blocks.map(plain).filter(Boolean).join("\n");
  return { id, ...head, end, words: docWords({ type: "doc", content: blocks }), links: [...new Set(all.flatMap((x) => x.hosts))], visuals: all.flatMap((x) => x.images).map((i) => i.src), seen: all.flatMap((x) => x.images), body };
}

/** What finds a part again in a later copy of the article: its id in the map, level, text, position and the headings above it. */
export const refOf = ({ id, level, text, index, parents }: Part): PartRef => ({ id, level, text, index, parents });

/** The headings a heading at `level` sits under: those still open above it, outermost first. */
const openAbove = (open: Head[], level: PartLevel) => open.filter((o) => o.level < level);

/** Splits the article's top-level blocks into parts. A part with no content (an intro with nothing before the first heading) is dropped. */
export function docParts(doc: PmNode): Part[] {
  const blocks = doc.content ?? [];
  const parts: Part[] = [];
  let head: Head = { level: INTRO_LEVEL, text: INTRO_TEXT, index: -1, parents: [], start: 0 };
  let open: Head[] = [];
  const close = (end: number) => {
    // The heading itself names the part; its body is what follows it.
    const from = head.level === INTRO_LEVEL ? head.start : head.start + 1;
    if (head.level === INTRO_LEVEL && end === head.start) return;
    parts.push(build(blocks.slice(from, end), `p${parts.length}`, head, end));
  };
  blocks.forEach((b, i) => {
    const level = headingLevel(b);
    if (level === INTRO_LEVEL) return;
    close(i);
    const above = openAbove(open, level);
    head = { level, text: plain(b).trim(), index: head.index + 1, parents: above.map((o) => o.text), start: i };
    open = [...above, head];
  });
  close(blocks.length);
  return parts;
}

const cut = (s: string, max: number, id: string) => (s.length > max ? `${s.slice(0, max)}\n${CUT_MARK(id)}` : s);
const label = (p: Part) => (p.level === INTRO_LEVEL ? "intro" : `H${p.level} "${p.text}"`);
const line = (p: Part) => `${p.id}  ${label(p)}  ${p.words} words  links: ${p.links.join(", ") || "none"}  visuals: ${p.visuals.length}`;

const SEEN_ALT_MAX = 200;
/** "Already in the article:" and a line per image, or nothing when the article has none. */
const seenBlock = (parts: Part[]): string => {
  const lines = parts.flatMap((p) => p.seen.map((i) => `${p.id}  "${i.alt.slice(0, SEEN_ALT_MAX)}"  caption: ${i.caption}`));
  return lines.length ? `Already in the article:\n${lines.join("\n")}` : "";
};

export type MapExtra = { keyword?: string; intent?: string; examples?: { name: string; url: string }[] };

/** The text the agent reads first: a line per part, then each part's body (cut long). */
export function articleMap(parts: Part[], extra: MapExtra): string {
  const head: string[] = [];
  if (extra.keyword) head.push(`Keyword: ${extra.keyword}`);
  if (extra.intent) head.push(`Intent: ${extra.intent}`);
  if (extra.examples?.length) head.push(`Examples:\n${extra.examples.map((e) => `- ${e.name} ${e.url}`).join("\n")}`);
  const out = [...head, parts.map(line).join("\n"), seenBlock(parts)].filter(Boolean).join("\n\n");
  // Each part's body in turn, until the map is full: the part that doesn't fit is cut with a read_part pointer.
  return parts.reduce(
    (acc, p) => {
      if (acc.full) return acc;
      const section = `\n\n## ${p.id}\n${cut(p.body, PART_CHARS, p.id)}`;
      if (acc.text.length + section.length <= MAP_CHARS) return { text: acc.text + section, full: false };
      const room = MAP_CHARS - acc.text.length - CUT_MARK(p.id).length - 1;
      return { text: room > 0 ? `${acc.text}${section.slice(0, room)}\n${CUT_MARK(p.id)}` : acc.text, full: true };
    },
    { text: out, full: false },
  ).text;
}
