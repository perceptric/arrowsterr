// Splits an article (ProseMirror JSON) into parts and writes the text map the visual agent reads.
// A part starts at every H2, H3 and H4; blocks before the first one are the intro. Pure.
import { docWords } from "../articleGrid.ts";
import type { PmNode } from "../docHtml.ts";
import { domainOf } from "../sources.ts";
import type { Part } from "./types.ts";

export const PART_CHARS = 1500;
export const MAP_CHARS = 60_000;

const INTRO_TEXT = "intro";
const FIRST_PART_LEVEL = 2;
const LAST_PART_LEVEL = 4;
const CUT_MARK = (id: string) => `[cut: read_part ${id}]`;

type PartLevel = Part["level"];

const headingLevel = (n: PmNode): PartLevel | 0 => {
  if (n.type !== "heading") return 0;
  const level = Number(n.attrs?.level);
  return level >= FIRST_PART_LEVEL && level <= LAST_PART_LEVEL ? (level as PartLevel) : 0;
};

/** The plain text of a node: text runs joined, blocks on their own lines. */
function plain(n: PmNode): string {
  if (n.type === "text") return n.text ?? "";
  const kids = n.content ?? [];
  const inline = kids.every((k) => k.type === "text" || k.type === "hardBreak");
  if (inline) return kids.map((k) => (k.type === "hardBreak" ? "\n" : (k.text ?? ""))).join("");
  return kids.map(plain).filter(Boolean).join("\n");
}

function collect(n: PmNode, links: Set<string>, visuals: string[]) {
  for (const m of n.marks ?? []) {
    if (m.type !== "link") continue;
    const host = domainOf(String(m.attrs?.href ?? ""));
    if (host) links.add(host);
  }
  if (n.type === "image" && typeof n.attrs?.src === "string") visuals.push(n.attrs.src);
  for (const k of n.content ?? []) collect(k, links, visuals);
}

function build(blocks: PmNode[], id: string, level: PartLevel, text: string, index: number, start: number, end: number): Part {
  const links = new Set<string>();
  const visuals: string[] = [];
  for (const b of blocks) collect(b, links, visuals);
  const body = blocks.map(plain).filter(Boolean).join("\n");
  return { id, level, text, index, start, end, words: docWords({ type: "doc", content: blocks }), links: [...links], visuals, body };
}

/** Splits the article's top-level blocks into parts. A part with no content (an intro with nothing before the first heading) is dropped. */
export function docParts(doc: PmNode): Part[] {
  const blocks = doc.content ?? [];
  const parts: Part[] = [];
  let level: PartLevel = 0;
  let text = INTRO_TEXT;
  let start = 0;
  let heading = -1;
  const close = (end: number) => {
    // The heading itself names the part; its body is what follows it.
    const from = level === 0 ? start : start + 1;
    if (level === 0 && end === start) return;
    parts.push(build(blocks.slice(from, end), `p${parts.length}`, level, text, heading, start, end));
  };
  blocks.forEach((b, i) => {
    const l = headingLevel(b);
    if (!l) return;
    close(i);
    level = l;
    text = plain(b).trim();
    start = i;
    heading += 1;
  });
  close(blocks.length);
  return parts;
}

const cut = (s: string, max: number, id: string) => (s.length > max ? `${s.slice(0, max)}\n${CUT_MARK(id)}` : s);
const label = (p: Part) => (p.level === 0 ? "intro" : `H${p.level} "${p.text}"`);
const line = (p: Part) => `${p.id}  ${label(p)}  ${p.words} words  links: ${p.links.join(", ") || "none"}  visuals: ${p.visuals.length}`;

export type MapExtra = { keyword?: string; intent?: string; examples?: { name: string; url: string }[] };

/** The text the agent reads first: a line per part, then each part's body (cut long). */
export function articleMap(parts: Part[], extra: MapExtra): string {
  const head: string[] = [];
  if (extra.keyword) head.push(`Keyword: ${extra.keyword}`);
  if (extra.intent) head.push(`Intent: ${extra.intent}`);
  if (extra.examples?.length) head.push(`Examples:\n${extra.examples.map((e) => `- ${e.name} ${e.url}`).join("\n")}`);
  const out = [...head, parts.map(line).join("\n")].filter(Boolean).join("\n\n");
  let text = out;
  for (const p of parts) {
    const section = `\n\n## ${p.id}\n${cut(p.body, PART_CHARS, p.id)}`;
    if (text.length + section.length > MAP_CHARS) {
      const room = MAP_CHARS - text.length - CUT_MARK(p.id).length - 1;
      if (room > 0) text += `${section.slice(0, room)}\n${CUT_MARK(p.id)}`;
      break;
    }
    text += section;
  }
  return text;
}
