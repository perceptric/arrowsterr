// The score a draft gets in Drafts (docs/drafts-api.md), for drafts written anywhere: in the app, in someone's own AI
// through MCP, or imported. It checks what code can check: length against the brief's word target, the brief's
// sections and entities, links, headings, and layout slips such as a line that leads into a list that isn't there. How
// it reads is up to the brand's samples (styleSamples.ts). Pure: the editor's document and the brief in, numbers and
// fixes out. Shared by the server and tests.

import type { PmNode } from "./docHtml.ts";
import type { WriterBrief } from "./writerBrief.ts";
import { maxLinks } from "./linkBudget.ts";

export type DraftScore = {
  /** 0 to 100. */
  score: number;
  words: number;
  /** The brief's word target, when the draft's piece has a brief. */
  target: number | null;
  h2s: string[];
  links: number;
  /** The brief's H2s the draft has, and the ones it still needs. Null without a brief. */
  sections: { covered: string[]; missing: string[] } | null;
  /** The brief's entities (names and terms) the draft uses, and the ones it doesn't. Null without a brief. */
  entities: { used: string[]; missing: string[] } | null;
  /** Layout slips, with the H2 they sit under and the words they are about. */
  layout: { why: string; section: string; text: string }[];
  /** What to fix first, in plain words. */
  fixes: string[];
};

const MAX_LAYOUT = 20;
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

const plainOf = (n: PmNode): string => (n.type === "text" ? (n.text ?? "") : (n.content ?? []).map(plainOf).join(n.type === "paragraph" || n.type === "listItem" ? " " : ""));

const LISTS = ["bulletList", "orderedList", "table"];
const LIST_START = /^\s*(?:[-*•]|\d{1,2}[.)])\s+\S/;

/** What reads as broken on the page: a line that leads into nothing, a list typed as text, Markdown signs left in, an
 * empty heading, two tables or two images in a row. */
export function layoutSlips(content: PmNode): DraftScore["layout"] {
  const out: DraftScore["layout"] = [];
  const nodes = (content.content ?? []).filter((n) => n.type !== "note" && (n.type !== "paragraph" || plainOf(n).trim()));
  let section = "Intro";
  nodes.forEach((n, i) => {
    const text = plainOf(n).trim();
    const next = nodes[i + 1];
    const slip = (why: string) => out.push({ why, section, text: text.slice(-200) });
    if (n.type === "heading") {
      if (Number(n.attrs?.level) === 2) section = text || "Untitled";
      if (!text) slip("an empty heading");
      else if (!next || (next.type === "heading" && Number(next.attrs?.level) <= Number(n.attrs?.level))) slip("a heading with nothing under it");
    } else if (n.type === "paragraph") {
      if (text.endsWith(":") && (!next || next.type === "heading")) slip("a line that leads into nothing");
      if (LIST_START.test(text)) slip("a list typed as plain text");
      if (/\*\*|\]\(https?:/.test(text)) slip("Markdown signs left in the text");
    } else if (next && next.type === n.type && (n.type === "table" || n.type === "image")) slip(`two ${n.type}s in a row`);
    else if (LISTS.includes(n.type) && n.content?.length === 1) slip(n.type === "table" ? "a table with one row" : "a list with one item");
  });
  return out;
}

function countLinks(n: PmNode): number {
  const own = n.marks?.some((m) => m.type === "link") ? 1 : 0;
  return own + (n.content ?? []).reduce((sum, c) => sum + countLinks(c), 0);
}

/** Score a draft, against its brief when there is one. */
export function scoreDraft(content: PmNode, brief: Pick<WriterBrief, "wordTarget" | "outline" | "entities"> | null): DraftScore {
  const text = plainOf(content);
  const words = text.split(/\s+/).filter(Boolean).length;
  const h2s = (content.content ?? []).filter((n) => n.type === "heading" && Number(n.attrs?.level) === 2).map((n) => plainOf(n).trim());
  const links = countLinks(content);
  const layout = layoutSlips(content).slice(0, MAX_LAYOUT);
  const target = brief?.wordTarget && brief.wordTarget > 0 ? brief.wordTarget : null;

  let cover: DraftScore["sections"] = null;
  if (brief?.outline?.length) {
    const have = h2s.map(norm);
    const covered: string[] = [];
    const missing: string[] = [];
    for (const o of brief.outline) {
      const want = norm(o.h2);
      const words = want.split(" ").filter((w) => w.length > 3);
      const hit = have.some((h) => h === want || h.includes(want) || want.includes(h) || (words.length > 0 && words.filter((w) => h.includes(w)).length / words.length >= 0.6));
      (hit ? covered : missing).push(o.h2);
    }
    cover = { covered, missing };
  }

  let ents: DraftScore["entities"] = null;
  if (brief?.entities?.length) {
    const low = norm(text);
    const used = brief.entities.filter((e) => norm(e) && low.includes(norm(e)));
    ents = { used, missing: brief.entities.filter((e) => !used.includes(e)) };
  }

  // The score: 100, less for what's missing or off. Each part has a cap, so one problem can't sink the rest.
  let score = 100;
  const fixes: string[] = [];
  if (target) {
    const ratio = words / target;
    if (ratio < 0.6) {
      score -= 25;
      fixes.push(`Write more: ${words} words against a target of ${target}.`);
    } else if (ratio < 0.85) {
      score -= 10;
      fixes.push(`It's a little short: ${words} words against a target of ${target}.`);
    }
  } else if (words < 600) {
    score -= 15;
    fixes.push(`It's short at ${words} words. Most pieces that get cited run 1,200 words or more.`);
  }
  if (cover && cover.missing.length) {
    score -= Math.round((30 * cover.missing.length) / (cover.covered.length + cover.missing.length));
    fixes.push(`Add the brief's sections it's missing: ${cover.missing.slice(0, 5).join("; ")}${cover.missing.length > 5 ? "; and more" : ""}.`);
  }
  if (ents && ents.missing.length) {
    score -= Math.round((15 * ents.missing.length) / brief!.entities.length);
    fixes.push(`Use these names and terms from the brief: ${ents.missing.slice(0, 8).join(", ")}.`);
  }
  if (!h2s.length) {
    score -= 10;
    fixes.push("Break it up with H2 headings, one for each question the reader has.");
  }
  if (!links) {
    score -= 5;
    fixes.push("Link to your sources and to related pages on your site.");
  } else if (links > maxLinks(words)) {
    score -= 10;
    fixes.push(`Take out links: it has ${links}, and ${maxLinks(words)} is plenty for ${words} words. Keep the ones behind a statistic or a quote, and your own pages once each.`);
  }
  if (layout.length) {
    score -= Math.min(20, layout.length * 4);
    fixes.push(`Fix the layout: ${layout.slice(0, 3).map((l) => `${l.why} under "${l.section}"`).join("; ")}.`);
  }
  return { score: Math.max(0, Math.min(100, score)), words, target, h2s, links, sections: cover, entities: ents, layout, fixes };
}
