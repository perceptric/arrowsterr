// The score a draft gets in Drafts (docs/drafts-api.md), for drafts written anywhere: in the app, in someone's own AI
// through MCP, or imported. It checks what code can check: the house style lint (houseRules.ts), length against the
// brief's word target, the brief's sections and entities, links and headings. Pure: the editor's document and the
// brief in, numbers and fixes out. Shared by the server and tests.

import { lintDraft, type LintBlock, type LintSection } from "./houseRules.ts";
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
  /** House style problems, with the H2 they sit under and the words that tripped them. */
  style: { rule: string; why: string; section: string; text: string }[];
  /** What to fix first, in plain words. */
  fixes: string[];
};

const MAX_STYLE = 40;
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** A node's inline content as the writer's Markdown-ish text: links as [text](url), bold as **text**. */
function md(n: PmNode): string {
  if (n.type === "text") {
    let t = n.text ?? "";
    const link = n.marks?.find((m) => m.type === "link");
    if (n.marks?.some((m) => m.type === "bold")) t = `**${t}**`;
    if (link) t = `[${t}](${String(link.attrs?.href ?? "")})`;
    return t;
  }
  if (n.type === "hardBreak") return " ";
  return (n.content ?? []).map(md).join("");
}

const plainOf = (n: PmNode): string => (n.type === "text" ? (n.text ?? "") : (n.content ?? []).map(plainOf).join(n.type === "paragraph" || n.type === "listItem" ? " " : ""));

/** The document as the lint's sections: the intro, then one per H2, with H3s read as part of their H2. */
export function lintSections(content: PmNode): LintSection[] {
  const sections: LintSection[] = [{ key: "intro", h2: "", blocks: [] }];
  const push = (b: LintBlock) => sections.at(-1)!.blocks.push(b);
  for (const n of content.content ?? []) {
    if (n.type === "heading") {
      const level = Number(n.attrs?.level ?? 2);
      const text = plainOf(n).trim();
      if (level === 2) sections.push({ key: /question|faq/i.test(text) ? "faq" : `s${sections.length}`, h2: text, blocks: [] });
      continue;
    }
    if (n.type === "paragraph") {
      const text = md(n).trim();
      if (text) push({ type: "p", text, items: [], rows: [] });
    } else if (n.type === "blockquote") push({ type: "quote", text: (n.content ?? []).map(md).join(" ").trim(), items: [], rows: [] });
    else if (n.type === "bulletList" || n.type === "orderedList")
      push({ type: n.type === "bulletList" ? "ul" : "ol", text: "", items: (n.content ?? []).map((li) => md(li.content?.[0] ?? li).trim()).filter(Boolean), rows: [] });
    else if (n.type === "table") push({ type: "table", text: "", items: [], rows: (n.content ?? []).map((r) => (r.content ?? []).map((c) => plainOf(c).trim())) });
  }
  return sections.filter((s, i) => i > 0 || s.blocks.length);
}

function countLinks(n: PmNode): number {
  const own = n.marks?.some((m) => m.type === "link") ? 1 : 0;
  return own + (n.content ?? []).reduce((sum, c) => sum + countLinks(c), 0);
}

/** The words a finding id points to: section.block.sentence, or section.block.iN for a list item. */
function findingText(sections: LintSection[], id: string): string {
  const [si, bi, k] = id.split(".");
  const b = sections[Number(si)]?.blocks[Number(bi)];
  if (!b) return "";
  if (k?.startsWith("i")) return b.items[Number(k.slice(1))] ?? "";
  const sentences = b.text.split(/(?<=[.!?])\s+/);
  return (sentences[Number(k)] ?? b.text).replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*/g, "");
}

/** Score a draft against the house style and, when there is one, its brief. style false: the brand writes from its own
 * sample articles (styleSamples.ts), so the house style says nothing about it. */
export function scoreDraft(content: PmNode, brief: Pick<WriterBrief, "wordTarget" | "outline" | "entities"> | null, allow: string[] = [], opts: { style?: boolean } = {}): DraftScore {
  const text = plainOf(content);
  const words = text.split(/\s+/).filter(Boolean).length;
  const h2s = (content.content ?? []).filter((n) => n.type === "heading" && Number(n.attrs?.level) === 2).map((n) => plainOf(n).trim());
  const links = countLinks(content);
  const sections = lintSections(content);
  const findings = opts.style === false ? [] : lintDraft(sections, [], allow);
  const style = findings.slice(0, MAX_STYLE).map((f) => ({ rule: f.rule, why: f.why, section: sections[Number(f.id.split(".")[0])]?.h2 || "Intro", text: findingText(sections, f.id).slice(0, 240) }));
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
  if (findings.length) {
    score -= Math.min(30, findings.length * 2);
    const top = Object.entries(findings.reduce<Record<string, number>>((acc, f) => ({ ...acc, [f.why]: (acc[f.why] ?? 0) + 1 }), {}))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([why, n]) => `${why} (${n})`);
    fixes.push(`Fix ${findings.length} house style problem${findings.length === 1 ? "" : "s"}, most often: ${top.join(", ")}.`);
  }
  return { score: Math.max(0, Math.min(100, score)), words, target, h2s, links, sections: cover, entities: ents, style, fixes };
}
