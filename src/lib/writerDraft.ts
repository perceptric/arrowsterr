// Agentic Writer, the draft (docs/content-v2.md, "How one article is made", steps 5 to 7).
//   1. The article, written in one go the way the brand's sample articles are written (writerSamples.ts), then new
//      words for any line that repeats a sample.
//   2. Check: one pass over the whole draft that names every sentence the saved sources don't support; they are
//      repaired from the sources or cut. Links that point outside the sources, the brief's internal links and the
//      brand's site are unlinked. Then the gaps it left are closed and the article is laid out (writerFormat.ts).
//   3. Images and modules: each interactive module the brief planned, built as one self-contained HTML block, checked,
//      retried once with the reason, then dropped if it still fails.
//   4. Save: the draft goes into docs (010_writer.sql), so the plain editor, Export and Publish work on it.
// Every step saves its output, so a killed job restarts where it stopped and never pays twice for a finished step.
// Pure: the database and the paid calls come in as `store` and `deps` (writerServer.ts), so tests run it offline.
import type { BriefRow, Outcome, PlannedModule, ResearchPack, SourcePage, WriterBrief, WriterContext } from "./writerBrief.ts";
import { draftPrefix, judgePrefix } from "./writerBrief.ts";
import { backedBy } from "./factAudit.ts";
import { scoreDraft } from "./draftScore.ts";
import type { PmNode } from "./docHtml.ts";
import { orSkip } from "./claudeRequest.ts";
import { countedTitle, layOut, leadsIn, leadsKept, looseLines, type Loose } from "./writerFormat.ts";
import { proofDraft, type Proof } from "./writerProof.ts";
import { articlePrompt, articleSections, copied, mendFixes, mendPrompt, rewordFixes, rewordPrompt } from "./writerSamples.ts";
import { modulePrompt, moduleStyle, validateModule, wrapModule, type Validation } from "./writerModules.ts";
import type { ImagesOut, MissingImage, PlacedImage } from "./writerImageTypes.ts";
import { splitSentences } from "./sentences.ts";
import { linkKey, onSite } from "./linkBudget.ts";
import { buildTemplate, isTemplate, specPrompt, specSchema, type TextBlock as TemplateBlock } from "./interactiveTemplates.ts";
import { kindLabel } from "./moduleCatalog.ts";

// ─────────────── shapes ───────────────
export type BlockType = "p" | "h3" | "ul" | "ol" | "quote" | "table";
/** start: the number an ordered list counts from, when it isn't 1. */
export type Block = { type: BlockType; text: string; items: string[]; rows: string[][]; start?: number };
export type Section = { key: string; h2: string; blocks: Block[] };
/** A module as the draft built it. text is a template's plain version (interactiveTemplates.ts), which goes in the
 * article right after the block. */
export type ModuleState = { status: "ok" | "retry" | "dropped"; attempts: number; html: string | null; error: string | null; text?: TemplateBlock[] };
/** The fact check's result: lines it cut, lines it repaired from the sources and links it took out. loose: lines the
 * cuts broke, waiting for new words (writerFormat.ts). */
export type Checked = { sections: Section[]; cut: { id: string; why: string }[]; unlinked: number; fixed?: { id: string; before: string; after: string; why: string }[]; loose?: Loose[] };
/** The article after the copy check. */
export type Styled = {
  sections: Section[];
  /** Lines that repeated a sample and were reworded or cut. */
  copied?: { id: string; why: string }[];
  /** The proof on the finished draft: Ship, or Hold with the reasons. */
  proof?: Proof;
  /** The score (draftScore.ts) on the finished draft. */
  score?: number;
  done?: boolean;
};

export type DraftStatus = "generating" | "ready" | "failed";
export type DraftRow = {
  id: string;
  workspace_id: string;
  brand_id: string | null;
  site_id: string;
  item_id: string;
  brief_id: string;
  doc_id: string | null;
  status: DraftStatus;
  step: "sections" | "style" | "check" | "images" | "modules" | "save" | "done";
  version: number;
  note: string | null;
  /** Older drafts were written section by section; the article is in styled now. */
  sections: (Section | null)[];
  checked: Checked | null;
  check_at: string | null;
  modules: (ModuleState | null)[];
  styled?: Styled | null;
  /** The images made for this version, and the ones left as notes. */
  images?: { placed: PlacedImage[]; missing: MissingImage[]; featured: PlacedImage | null } | null;
  period: string;
  words: number;
  error: string | null;
  ready_at: string | null;
};

export type DocOut = { title: string; content: Record<string, unknown>; words: number; meta: { title: string; metaTitle: string; description: string; slug: string; image?: string; schema?: string; schemaAuto?: boolean } };

export type DraftStore = {
  draft(id: string): Promise<DraftRow | null>;
  brief(id: string): Promise<BriefRow | null>;
  update(id: string, patch: Partial<DraftRow>): Promise<void>;
  /** Write the finished draft into its doc (made the first time) and return the doc's id. */
  saveDoc(d: DraftRow, doc: DocOut, at: string): Promise<string>;
};
export type DraftDeps = {
  context(d: DraftRow, b: BriefRow): Promise<{ ctx: WriterContext; pack: ResearchPack }>;
  /** The whole article as Markdown. */
  writeArticle(prefix: string, prompt: string): Promise<string>;
  /** New words for a few lines (REWORD_SCHEMA): the ones that repeat a sample, and the ones the fact check broke. Without it, they're cut. */
  reword?: (prefix: string, prompt: string) => Promise<unknown>;
  /** The fact check, by the judge, reading the source pages at length (judgePrefix). */
  check(prefix: string, prompt: string): Promise<unknown>;
  buildModule(prefix: string, prompt: string): Promise<unknown>;
  /** A template's spec (interactiveTemplates.ts). Without it, the picker and the calculator are built as free modules. */
  spec?: (prefix: string, prompt: string, schema: Record<string, unknown>) => Promise<unknown>;
  /** The image step (writerImagesServer.ts). Without it, images stay notes. */
  images?: (a: { draft: DraftRow; brief: WriterBrief; sections: Section[]; ctx: WriterContext; prefix: string }) => Promise<ImagesOut>;
  /**
   * The visual agent (visuals/server.ts), for a workspace with ai_settings.visualAgent on: the image step is skipped,
   * and a run starts on the saved doc. Its tasks are part of the article's.
   */
  visuals?: { on: (workspaceId: string) => Promise<boolean>; start: (p: { workspaceId: string; docId: string; draftId: string }) => Promise<void> };
  validate?: (html: string) => Validation;
  model: string;
  now?: () => number;
  budgetMs?: number; // stop starting paid calls after this long, and come back for the rest
};

export const BUDGET_MS = 90_000; // a turn plus one long call stays under the worker route's 300 seconds
export const JUDGE_START_MS = 20_000; // the judge's long calls start only this early in a turn, so they fit in it too
export const MODULE_TRIES = 2; // the first build and one retry
/** The image step's output when the visual agent makes the visuals instead: no images, no notes for them. */
const NO_IMAGES: NonNullable<DraftRow["images"]> = { placed: [], missing: [], featured: null };
const FAQ = "Frequently asked questions";

const S = { type: "string" } as const;

// ─────────────── the fact check ───────────────
export const sentences = splitSentences;
export const stripLinks = (s: string) => s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, "$1 <$2>").replace(/\*\*([^*]+)\*\*/g, "$1");

/** Every sentence, list item and table row with an id the check can name: section.block.sentence. */
export function claimLines(sections: Section[]): { id: string; text: string }[] {
  const out: { id: string; text: string }[] = [];
  sections.forEach((s, si) =>
    s.blocks.forEach((b, bi) => {
      if (b.type === "p" || b.type === "quote") sentences(b.text).forEach((t, k) => out.push({ id: `${si}.${bi}.${k}`, text: t }));
      else if (b.type === "ul" || b.type === "ol") b.items.forEach((t, k) => out.push({ id: `${si}.${bi}.i${k}`, text: t }));
      else if (b.type === "table") b.rows.slice(1).forEach((r, k) => out.push({ id: `${si}.${bi}.r${k + 1}`, text: r.join(" | ") }));
    }),
  );
  return out;
}

export const CHECK_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["cut"],
  properties: { cut: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "why", "fix"], properties: { id: S, why: S, fix: S } } } },
};

export function checkPrompt(sections: Section[]): string {
  return `Check this draft against the numbered sources above. A claim is supported when a source above says it, or it is common knowledge, or it is the brand describing itself in the Brand Voice.

List the id of every sentence, list item or table row that makes a claim the sources don't support: a number, a fact, a quote, a study, a product detail or a link to a page that doesn't say it. Opinions, advice, transitions and questions are fine, and so is a made-up example the text calls an example, as long as it says nothing about a real company. When in doubt about a number, name it.

For each one, give fix: the line rewritten so a source page above supports every part of it. Read the page itself, not only the notes: correct the number, name or detail to what the page says, or soften the claim to what it does say. Keep a link the line already has, pointed at that page, and never add one. Keep the line's job in its paragraph, its length and the way it talks. A list item, a line that leads into a list and the first line of an answer always get a fix when any version of them is true, since the lines around them need them. Leave fix empty when no page supports any version of the line; it is then cut.

The draft (id: text, with links as <url>):
${claimLines(sections)
  .map((l) => `${l.id}: ${stripLinks(l.text)}`)
  .join("\n")}

Reply with cut: [{id, why, fix}], and an empty list when everything is supported.`;
}

/**
 * Repair or cut what the check named, and unlink every link that isn't a saved source, an internal link or the
 * brand's site. A repair is kept when every value it adds is in the sources (corpus); otherwise the line is cut. A line
 * that led into a list or table goes with it.
 */
export function applyCheck(sections: Section[], named: { id: string; why: string; fix?: string }[], allowed: { urls: string[]; domain: string }, corpus = ""): Checked {
  const backed = backedBy(corpus);
  const repairs = new Map<string, string>();
  const fixed: NonNullable<Checked["fixed"]> = [];
  const repairOf = (id: string, old: string): string | null => {
    const c = named.find((x) => x.id === id);
    const fix = c?.fix?.trim();
    if (!c || !fix || fix === old) return null;
    if (!backed(fix) && !backedBy(`${old}\n${corpus}`)(fix)) return null;
    repairs.set(id, fix);
    fixed.push({ id, before: old, after: fix, why: c.why });
    return fix;
  };
  const ids = new Set(named.map((c) => c.id));
  const ok = new Set(allowed.urls.map(linkKey));
  let unlinked = 0;
  const fix = (t: string) =>
    t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, anchor: string, url: string) => {
      if (ok.has(linkKey(url)) || onSite(url, allowed.domain)) return all;
      unlinked++;
      return anchor;
    });
  const out = sections
    .map((s, si) => ({
      ...s,
      blocks: s.blocks
        .map((b, bi): Block | null => {
          if (b.type === "p" || b.type === "quote") {
            const kept = sentences(b.text).flatMap((t, k) => (ids.has(`${si}.${bi}.${k}`) ? [repairOf(`${si}.${bi}.${k}`, t)].filter((x): x is string => x !== null) : [t]));
            return kept.length ? { ...b, text: fix(kept.join(" ")) } : null;
          }
          if (b.type === "ul" || b.type === "ol") {
            const items = b.items.flatMap((t, k) => (ids.has(`${si}.${bi}.i${k}`) ? [repairOf(`${si}.${bi}.i${k}`, t)].filter((x): x is string => x !== null) : [t])).map(fix);
            return items.length ? { ...b, items } : null;
          }
          if (b.type === "table") {
            const rows = b.rows.filter((_, k) => k === 0 || !ids.has(`${si}.${bi}.r${k}`)).map((r) => r.map(fix));
            return rows.length > 1 ? { ...b, rows } : null;
          }
          return { ...b, text: fix(b.text) };
        })
        .flatMap((b, i, all): Block[] => {
          const was = s.blocks[i + 1]?.type;
          if (b?.type !== "p" || all[i + 1] !== null || !(was === "ul" || was === "ol" || was === "table") || !leadsIn(b.text)) return b ? [b] : [];
          const text = sentences(b.text).slice(0, -1).join(" ");
          return text ? [{ ...b, text }] : [];
        }),
    }))
    // An h3 left with nothing under it goes too.
    .map((s) => ({ ...s, blocks: s.blocks.filter((b, i, all) => b.type !== "h3" || (all[i + 1] && all[i + 1].type !== "h3")) }))
    .filter((s) => s.key === "intro" || s.blocks.length);
  return { sections: out, cut: named.filter((c) => !repairs.has(c.id)).map((c) => ({ id: c.id, why: c.why })), unlinked, fixed };
}

// ─────────────── the doc ───────────────
type PMNode = { type: string; attrs?: Record<string, unknown>; content?: PMNode[]; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[] };

type PMMark = { type: string; attrs?: Record<string, unknown> };
// The inline Markdown the writer uses: an escaped sign, an image (dropped), `code`, a [link](url "title"), **bold**,
// *italic* and _italic_. Matches "**[Acme](https://a.com)**" and "_soon_", rejects "2 * 3" and "snake_case_name".
const INLINE = /\\([\\`*_[\]|~#])|!\[[^\]]*\]\([^)]*\)|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|\*\*(?=\S)(.+?)(?<=\S)\*\*|\*(?=[^\s*])([^*]+?)(?<=\S)\*|(?<![\p{L}\p{N}_])_(?=\S)([^_]+?)_(?![\p{L}\p{N}_])/gu;

/** Text with inline Markdown as editor text nodes. A mark inside another works: a bold link, a link with a bold word. */
export function inlineNodes(text: string, marks: PMMark[] = []): PMNode[] {
  const out: PMNode[] = [];
  const add = (t: string, more: PMMark[] = marks) => {
    if (t) out.push(more.length ? { type: "text", text: t, marks: more } : { type: "text", text: t });
  };
  let at = 0;
  for (const m of text.matchAll(INLINE)) {
    add(text.slice(at, m.index));
    const [, sign, code, words, href, bold, star, low] = m;
    if (sign) add(sign);
    else if (code) add(code, [...marks, { type: "code" }]);
    else if (words) out.push(...inlineNodes(words, [...marks, { type: "link", attrs: { href, target: "_blank", rel: "noopener noreferrer nofollow" } }]));
    else if (bold) out.push(...inlineNodes(bold, [...marks, { type: "bold" }]));
    else if (star || low) out.push(...inlineNodes(star ?? low, [...marks, { type: "italic" }]));
    at = m.index! + m[0].length;
  }
  add(text.slice(at));
  return out;
}
/** Text without its inline Markdown. */
export const inlinePlain = (t: string) => inlineNodes(t).map((n) => n.text).join("").replace(/\s+/g, " ").trim();

const para = (t: string): PMNode => {
  const content = inlineNodes(t);
  return content.length ? { type: "paragraph", content } : { type: "paragraph" };
};
const heading = (level: number, t: string): PMNode => ({ type: "heading", attrs: { level }, content: inlineNodes(t) });
const cellAttrs = { colspan: 1, rowspan: 1, colwidth: null };

function blockNodes(b: Block): PMNode[] {
  switch (b.type) {
    case "h3":
      return b.text.trim() ? [heading(3, b.text)] : [];
    case "ul":
    case "ol":
      return b.items.length ? [{ type: b.type === "ul" ? "bulletList" : "orderedList", ...(b.type === "ol" ? { attrs: { start: b.start ?? 1 } } : {}), content: b.items.map((i) => ({ type: "listItem", content: [para(i)] })) }] : [];
    case "quote":
      return b.text.trim() ? [{ type: "blockquote", content: [para(b.text)] }] : [];
    case "table": {
      const width = Math.max(0, ...b.rows.map((r) => r.length));
      if (b.rows.length < 2 || !width) return [];
      return [
        {
          type: "table",
          content: b.rows.map((r, ri) => ({
            type: "tableRow",
            content: Array.from({ length: width }, (_, ci) => ({ type: ri === 0 ? "tableHeader" : "tableCell", attrs: cellAttrs, content: [para(r[ci] ?? "")] })),
          })),
        },
      ];
    }
    default:
      return b.text.trim() ? [para(b.text)] : [];
  }
}

/** Blocks as editor nodes. Quotes in a row are one quote with several paragraphs, such as an email to copy. */
function nodesOf(blocks: Block[]): PMNode[] {
  const out: PMNode[] = [];
  for (const n of blocks.flatMap(blockNodes)) {
    const last = out.at(-1);
    if (n.type === "blockquote" && last?.type === "blockquote") last.content!.push(...n.content!);
    else out.push(n);
  }
  return out;
}

/**
 * Where the brief says an image helps in a section, as notes for the writer: "Image: what it shows. Alt: ...".
 * Notes show in the editor and never leave it (docHtml.ts and exportClean drop them), so nothing half-done publishes.
 */
export function imageNotes(b: Pick<WriterBrief, "images">, h2: string): PMNode[] {
  const key = (x: string) => x.toLowerCase().replace(/\s+/g, " ").trim();
  const want = h2 ? key(h2) : "intro";
  return (b.images ?? [])
    .filter((m) => key(m.placement) === want)
    .map((m) => ({ type: "note", content: [{ type: "text", text: `Image: ${m.shows}${m.alt ? ` Alt: ${m.alt}` : ""}` }] }));
}

/** A written section as editor nodes: its H2 (none for the intro), then its blocks. */
export const sectionNodes = (s: Section): PMNode[] => [...(s.h2 ? [heading(2, s.h2)] : []), ...nodesOf(s.blocks)];

/** One section of the Library grid as the brief plans it: its H2 (none for the intro), its key and its points. The points
 * someone edited on the review screen come first, and a section they added has only those. */
export function cellPlan(b: Pick<WriterBrief, "outline" | "angle" | "cards">, part: { kind: "intro" } | { kind: "section"; h2: string; index: number }, points: string[] = []): { key: string; h2: string; points: string[] } {
  const own = (key: string, planned: string[]) => (points.length ? points : (b.cards?.find((c) => c.key === key)?.points ?? planned));
  if (part.kind === "intro") return { key: "intro", h2: "", points: own("intro", [b.angle].filter(Boolean)) };
  const i = b.outline.findIndex((o) => keyOf(o.h2) === keyOf(part.h2));
  return i >= 0 ? { key: `h2-${i}`, h2: b.outline[i].h2, points: own(`h2-${i}`, b.outline[i].points) } : { key: `cell-${part.index}`, h2: part.h2, points };
}

const plainOf = (b: Block) => (b.type === "table" ? b.rows.map((r) => r.join(" ")).join(" ") : b.type === "ul" || b.type === "ol" ? b.items.join(" ") : b.text);
/**
 * The FAQ section as FAQPage structured data (JSON-LD, as a string), from its h3 questions and the text under each.
 * Empty when the draft has no FAQ. Publishing sends it with the article (writerPublish.ts, wpSync.ts).
 */
export function faqSchema(sections: Section[]): string {
  const faq = sections.find((s) => s.key === "faq");
  const pairs = (faq?.blocks ?? [])
    .reduce<{ q: string; a: string[] }[]>((acc, b) => (b.type === "h3" ? [...acc, { q: inlinePlain(b.text), a: [] }] : acc.length ? [...acc.slice(0, -1), { ...acc.at(-1)!, a: [...acc.at(-1)!.a, inlinePlain(plainOf(b))] }] : acc), [])
    .map((p) => ({ q: p.q, a: p.a.filter(Boolean).join(" ") }))
    .filter((p) => p.q && p.a);
  if (!pairs.length) return "";
  return JSON.stringify({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: pairs.map((p) => ({ "@type": "Question", name: p.q, acceptedAnswer: { "@type": "Answer", text: p.a } })) });
}
export const sectionPlain = (s: Section) => [s.h2, ...s.blocks.map(plainOf)].filter(Boolean).map(inlinePlain).join("\n\n");
const countWords = (s: string) => s.split(/\s+/).filter(Boolean).length;

type DraftImages = { placed: PlacedImage[]; missing: MissingImage[]; featured: PlacedImage | null };
const keyOf = (x: string) => x.toLowerCase().replace(/\s+/g, " ").trim();

/** An image the draft made, as an editor node. */
export const imageNode = (m: PlacedImage): PMNode => ({ type: "image", attrs: { src: m.src, alt: m.alt, title: m.caption ?? null, caption: m.caption ?? "", width: m.width, height: m.height } });

/** An image the draft couldn't make, as a note where it goes: "Add screenshot: ..." with the page and the reason. */
export const missingNote = (m: MissingImage): PMNode => ({ type: "note", content: [{ type: "text", text: `Add ${m.kind === "screenshot" ? "screenshot" : "image"}: ${m.shows}${m.url && !m.shows.includes(m.url) ? ` (${m.url})` : ""}. ${m.reason}` }] });

const textOf = (n: PMNode): string => n.text ?? (n.content ?? []).map(textOf).join("");

/** A section's blocks with its pictures spread through them: never between a line and the list or table it leads into,
 * and never two in a row while there's text to put between them. */
function withPictures(blocks: PMNode[], pics: PMNode[]): PMNode[] {
  const list = (n: PMNode | undefined) => ["bulletList", "orderedList", "table"].includes(n?.type ?? "");
  const slots = blocks.flatMap((n, i) => (n.type === "heading" || (n.type === "paragraph" && (textOf(n).trim().endsWith(":") || list(blocks[i + 1]))) ? [] : [i]));
  const out = [...blocks];
  const spread = Math.min(pics.length, slots.length);
  for (let k = spread - 1; k >= 0; k--) out.splice(slots[Math.floor((k * slots.length) / spread)] + 1, 0, pics[k]);
  return [...out, ...pics.slice(spread)];
}

/** A section that has its own table needs no module that shows one. */
const showsTable = (type: string) => type === "table" || type === "comparison";
const hasTable = (s: Section | undefined) => Boolean(s?.blocks.some((b) => b.type === "table"));

/**
 * The finished draft as the editor's document: sections in order, each section's images spread through its text, each
 * module after its section. With images made, the brief's image notes give way to the images and to notes for the
 * ones that need a person. The featured image goes into the doc's meta, where Publish reads it.
 */
export function buildDoc(
  b: WriterBrief,
  sections: Section[],
  modules: { module: PlannedModule; html: string; text?: TemplateBlock[] }[],
  images: DraftImages | null = null,
  title: string | null = null,
  dropped: { module: PlannedModule; error: string }[] = [],
): DocOut {
  // A built module, then its plain version when it's a template.
  const moduleNodes = (m: { html: string; text?: TemplateBlock[] }): PMNode[] => [{ type: "embed", attrs: { html: m.html } }, ...nodesOf((m.text ?? []).map((t) => ({ ...t, rows: [] })))];
  const droppedNote = (m: { module: PlannedModule; error: string }): PMNode => ({ type: "note", content: [{ type: "text", text: `Add ${kindLabel(m.module.type).toLowerCase()}: ${m.module.title}. ${m.error}`.trim() }] });
  const content: PMNode[] = [];
  const placed = new Set<number>();
  for (const s of sections) {
    const where = keyOf(s.key === "intro" ? "intro" : s.h2);
    if (s.h2) content.push(heading(2, s.h2));
    const blocks = nodesOf(s.blocks);
    const pics = images ? [...images.placed.filter((m) => keyOf(m.placement) === where).map(imageNode), ...images.missing.filter((m) => keyOf(m.placement) === where).map(missingNote)] : [];
    // Older briefs' images have no kind: they stay notes either way.
    const notes = images ? imageNotes({ images: (b.images ?? []).filter((m) => !m.kind) }, s.key === "intro" ? "" : s.h2) : imageNotes(b, s.key === "intro" ? "" : s.h2);
    content.push(...withPictures(blocks, pics), ...notes);
    modules.forEach((m, i) => {
      if (!placed.has(i) && s.h2 && m.module.placement.toLowerCase() === s.h2.toLowerCase()) {
        content.push(...moduleNodes(m));
        placed.add(i);
      }
    });
    for (const m of dropped) if (s.h2 && m.module.placement.toLowerCase() === s.h2.toLowerCase()) content.push(droppedNote(m));
  }
  // A module whose section was cut goes before the FAQ, or at the end.
  const faq = content.findIndex((n) => n.type === "heading" && n.content?.[0]?.text === FAQ);
  const rest = modules.filter((_, i) => !placed.has(i)).flatMap(moduleNodes);
  if (rest.length) content.splice(faq >= 0 ? faq : content.length, 0, ...rest);
  const words = countWords(sections.map(sectionPlain).join(" "));
  const schema = faqSchema(sections);
  const h1 = title || b.h1;
  const metaTitle = title && b.titles[0] === b.h1 ? title : (b.titles[0] ?? h1);
  return {
    title: h1,
    content: { type: "doc", content: content.length ? content : [{ type: "paragraph" }] },
    words,
    meta: { title: metaTitle, metaTitle, description: b.metaDescription, slug: b.slug, ...(images?.featured ? { image: images.featured.src } : {}), ...(schema ? { schema, schemaAuto: true } : {}) },
  };
}

// ─────────────── the job ───────────────
const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

const linksIn = (t: string) => [...t.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);

/** The pages behind the brief, in the brief's numbering. */
export function sourcesFor(b: WriterBrief, pack: ResearchPack): SourcePage[] {
  return b.research.sources.map((s) => {
    if (s.kind === "example") {
      const e = b.examples?.find((x) => x.url === s.url);
      return { url: s.url, title: s.title, domain: s.domain, kind: s.kind, position: null, words: s.words, headings: [], body: e?.page?.text ?? "" };
    }
    return pack.pages.find((p) => p.url === s.url) ?? { url: s.url, title: s.title, domain: s.domain, kind: s.kind, position: s.position, words: s.words, headings: [], body: "" };
  });
}

/**
 * Run (or resume) a draft as far as it can go in one turn. Finished steps are skipped; each paid call's output is
 * saved before the next. "wait" means come back for the rest (a time budget, so one turn stays short).
 */
export async function runDraft(store: DraftStore, deps: DraftDeps, id: string, version?: number): Promise<Outcome> {
  const now = deps.now ?? Date.now;
  const start = now();
  const over = () => now() - start > (deps.budgetMs ?? BUDGET_MS);
  // A turn that already saved something leaves the judge's long calls to the next turn, once it's past their start.
  let saved = false;
  const late = () => saved && now() - start > Math.min(JUDGE_START_MS, deps.budgetMs ?? BUDGET_MS);
  const later: Outcome = { state: "wait", seconds: 1, why: "next step" };
  let d = await store.draft(id);
  if (!d) return { state: "failed", error: "This draft was deleted." };
  if (d.status !== "generating" || (version !== undefined && d.version !== version)) return { state: "done" };
  const b = await store.brief(d.brief_id);
  if (!b?.brief) {
    const error = "The brief behind this draft is gone.";
    await store.update(id, { status: "failed", error });
    return { state: "failed", error };
  }
  const brief = b.brief;
  const { ctx, pack } = await deps.context(d, b);
  const sources = sourcesFor(brief, pack);
  const samples = ctx.samples ?? [];
  // The stable start of every call for this draft, cached by Claude: the brand, its samples and the research.
  const prefix = draftPrefix(ctx, pack, sources, brief);
  // The judge reads the source pages at length, for the fact check's repairs.
  const judge = judgePrefix(ctx, pack, sources, brief);
  // Everything a new value may come from: the pages, the notes and the brand facts.
  const corpus = [...sources.map((p) => p.body), ...(brief.notes ?? []).flatMap((n) => [n.fact, n.quote]), ctx.profile ?? ""].join("\n");
  const save = async (patch: Partial<DraftRow>) => {
    await store.update(id, patch);
    d = { ...d!, ...patch };
    saved = true;
  };
  // Read once a turn, and only when the images or the doc are reached.
  const workspaceId = d.workspace_id;
  const agent: { on?: Promise<boolean> } = {};
  const visualAgent = () => (agent.on ??= deps.visuals ? deps.visuals.on(workspaceId) : Promise.resolve(false));

  // Step 1: the article in one go, then new words for any line that repeats a sample.
  if (!d.styled?.done) {
    let st = d.styled;
    if (!st) {
      const secs = articleSections(await deps.writeArticle(prefix, articlePrompt(brief, ctx.brand.name, b.notes, d.note)), brief);
      if (secs.length < 2) throw new Error("The article came back without its sections.");
      st = { sections: secs };
      await save({ styled: st, step: "style" });
    }
    let secs = st.sections;
    const notes: NonNullable<Styled["copied"]> = [];
    const hits = copied(secs, samples);
    if (hits.length) {
      if (over()) return later;
      const fixes = rewordFixes(deps.reword ? await orSkip(deps.reword(prefix, rewordPrompt(secs, hits))) : null, hits);
      const all = secs.flatMap((s) => s.blocks.flatMap((x) => [x.text, ...x.items, ...x.rows.flat()])).join("\n");
      const allowed = { urls: linksIn(all), domain: ctx.brand.domain };
      secs = applyCheck(secs, fixes, allowed, all).sections;
      // A new wording that still repeats a sample goes.
      const again = copied(secs, samples);
      if (again.length) secs = applyCheck(secs, again.map((h) => ({ id: h.id, why: h.title })), allowed).sections;
      notes.push(...fixes.map((f) => ({ id: f.id, why: f.why })));
    }
    await save({ styled: { ...st, sections: secs, copied: notes, done: true }, step: "check" });
  }

  const urls = [...brief.research.sources.map((s) => s.url), ...brief.internalLinks.map((l) => l.url)];
  const allowed = { urls, domain: ctx.brand.domain };

  const examples = brief.examples ?? [];
  const styled = d.styled!.sections;

  // Step 2: the fact check, one call by the judge over the whole draft, reading the pages at length. A line the sources
  // don't support is repaired from them when it can be, and cut when it can't.
  if (!d.checked) {
    if (late()) return later;
    const raw = (await deps.check(judge, checkPrompt(styled))) as { cut?: unknown };
    const field = (c: unknown, k: string, n: number) => str((c as Record<string, unknown> | null)?.[k], n);
    const named = (Array.isArray(raw?.cut) ? raw.cut : []).map((c) => ({ id: field(c, "id", 40), why: field(c, "why", 300), fix: field(c, "fix", 1200) })).filter((c) => c.id);
    const first = applyCheck(styled, named, allowed, corpus);
    // A cut line that leads into a list that stays is kept for new words, so the list never stands there unexplained.
    const cut = new Set(first.cut.map((c) => c.id));
    const leads = leadsKept(styled, cut);
    const checked = leads.size ? applyCheck(styled, named.filter((c) => !leads.has(c.id)), allowed, corpus) : first;
    await save({ checked: { ...checked, loose: looseLines(styled, cut, checked.sections, leads) }, check_at: new Date(now()).toISOString(), step: "check" });
  }
  // The lines around the cuts get new words where they no longer read right, then the article is laid out.
  if (d.checked!.loose) {
    const { loose = [], ...checked } = d.checked!;
    let secs = checked.sections;
    if (loose.length) {
      if (over()) return later;
      // New words can use what the article says already, and the list lengths they were told.
      const known = [corpus, ...secs.map(sectionPlain), ...loose.map((l) => l.why)].join("\n");
      const raw = deps.reword ? await orSkip(deps.reword(prefix, mendPrompt(secs, loose))) : null;
      secs = applyCheck(secs, mendFixes(raw, loose, secs, known), allowed, known).sections;
    }
    await save({ checked: { ...checked, sections: layOut(secs, ctx.brand.domain) }, step: "images" });
  }
  const final = d.checked!.sections;

  // Step 3: images. The worker takes the screenshots and draws the rest; this waits for it without paying. With the
  // visual agent on, the step is skipped: the agent works on the saved doc (below).
  if (!d.images && (await visualAgent())) await save({ images: NO_IMAGES, step: "modules" });
  if (!d.images && deps.images) {
    const out = await deps.images({ draft: d, brief, sections: final, ctx, prefix });
    if (out.state === "wait") return { state: "wait", seconds: 15, why: out.why };
    await save({ images: { placed: out.placed, missing: out.missing, featured: out.featured }, step: "modules" });
  }

  // Then the modules, each built, checked, retried once, or dropped.
  const validate = deps.validate ?? validateModule;
  const mods = [...d.modules];
  for (let j = 0; j < brief.modules.length; j++) {
    const m = brief.modules[j];
    const state = mods[j];
    if (state && state.status !== "retry") continue;
    const section = final.find((s) => s.h2.toLowerCase() === m.placement.toLowerCase());
    if (showsTable(m.type) && hasTable(section)) {
      mods[j] = { status: "dropped", attempts: 0, html: null, error: null };
      await save({ modules: mods, step: j === brief.modules.length - 1 ? "save" : "modules" });
      continue;
    }
    if (over()) return later;
    const attempts = (state?.attempts ?? 0) + 1;
    const sectionText = section ? sectionPlain(section) : "";
    if (deps.spec && brief.notes && isTemplate(m.type)) {
      // A template (Phase 3): Claude fills a small spec, code checks it and builds the block.
      const picks = examples.map((e) => e.name);
      const about = Object.fromEntries(examples.map((e) => [e.name, e.opener]));
      const headings = [brief.h1, ...brief.outline.map((o) => o.h2)];
      const raw = await deps.spec(prefix, specPrompt(m.type, m, { keyword: b.keyword, brand: ctx.brand.name, section: sectionText, notes: brief.notes, picks, headings }, state?.error), specSchema(m.type));
      const built = buildTemplate(m.type, raw, { notes: brief.notes, picks, about, headings, sources: brief.research.sources });
      const v = built.ok ? validate(built.html) : built;
      mods[j] = built.ok && v.ok ? { status: "ok", attempts, html: wrapModule(built.html, m, ctx.kit), error: null, text: built.text } : { status: attempts >= MODULE_TRIES ? "dropped" : "retry", attempts, html: null, error: v.ok ? "" : v.error };
    } else {
      const raw = (await deps.buildModule(prefix, modulePrompt(m, { keyword: b.keyword, brand: ctx.brand.name, section: sectionText, style: moduleStyle(ctx.kit, ctx.guidelines) }, state?.error))) as { html?: unknown };
      const html = str(raw?.html, 200_000);
      const v = validate(html);
      mods[j] = v.ok ? { status: "ok", attempts, html: wrapModule(html, m, ctx.kit), error: null } : { status: attempts >= MODULE_TRIES ? "dropped" : "retry", attempts, html: null, error: v.error };
    }
    await save({ modules: mods, step: j === brief.modules.length - 1 && mods[j]!.status !== "retry" ? "save" : "modules" });
    if (mods[j]!.status === "retry") j--; // try it again now, with the reason
  }

  // The proof on the finished text: Ship, or Hold with the reasons. Free.
  if (d.styled && !d.styled.proof) await save({ styled: { ...d.styled, proof: proofDraft(final), score: scoreDraft(buildDoc(brief, final, []).content as PmNode, brief).score } });

  // Step 4: into the doc. Free, and safe to repeat.
  const built = brief.modules.map((module, j) => ({ module, html: mods[j]?.status === "ok" ? mods[j]!.html! : "", text: mods[j]?.text })).filter((m) => m.html);
  // A template that couldn't be built stays as a note where it goes, so a person can add it. One left out for the
  // section's own table (no error) leaves none.
  const dropped = brief.notes ? brief.modules.flatMap((module, j) => (mods[j]?.status === "dropped" && mods[j]!.error !== null && isTemplate(module.type) ? [{ module, error: mods[j]!.error ?? "" }] : [])) : [];
  const doc = buildDoc(brief, final, built, d.images ?? null, countedTitle(brief.h1, final), dropped);
  const at = new Date(now()).toISOString();
  const docId = await store.saveDoc(d, doc, at);
  // Before the draft is ready, so a job that dies here starts it on its retry (a run already going is reused).
  if (deps.visuals && (await visualAgent())) await deps.visuals.start({ workspaceId: d.workspace_id, docId, draftId: d.id });
  await save({ doc_id: docId, status: "ready", step: "done", words: doc.words, ready_at: at, error: null });
  return { state: "done" };
}

// ─────────────── the month's drafts ───────────────
export type DraftRef = { id: string; status: DraftStatus; doc_id: string | null; ready_at: string | null; version: number };
export type QuotaStore = {
  draftFor(itemId: string): Promise<DraftRef | null>;
  /** True when someone changed the draft's doc after the job last wrote it. */
  editedByHand(d: DraftRef): Promise<boolean>;
  /** Make the topic's first draft if the brand's month has room (writer_take_draft in 050). */
  take(row: { workspace_id: string; brand_id: string | null; site_id: string; item_id: string; brief_id: string; period: string; created_by: string | null }, limit: number, scope?: "brand" | "workspace"): Promise<{ outcome: "created" | "exists" | "full"; id: string | null }>;
  /** Start the draft over from the brief: a new version, nothing counted. */
  regenerate(id: string, patch: { brief_id: string; note: string | null }): Promise<number>;
  /** Pricing v8: take a new article's tasks. Not ok when the month's tasks and task packs can't cover it. */
  pay?(workspaceId: string, tasks: number): Promise<{ ok: true; giveBack: () => Promise<void> } | { ok: false; error: string }>;
};
/** Why a draft can't start: the plan's articles for the month, or Free's one article, are used. */
export function fullMessage(ask: Pick<DraftAsk, "limit" | "period" | "scope">) {
  if (ask.period === "once") return "Free includes 1 article to try. Pick a plan to write more: each article takes 200 tasks.";
  if (ask.scope === "workspace") return `This workspace used this month's ${ask.limit} ${ask.limit === 1 ? "article" : "articles"}. Move up a plan for more, or ask us for a 10-article pack.`;
  return `This brand used this month's ${ask.limit} drafts.`;
}

export type DraftAsk = { brief: BriefRow; limit: number; period: string; scope?: "brand" | "workspace"; tasks?: number; note?: string | null; confirm?: boolean; userId?: string | null };
export type DraftAnswer = { ok: true; draftId: string; version: number; counted: boolean; started: boolean } | { ok: false; status: number; error: string; edited?: boolean };
const EDITED: DraftAnswer = { ok: false, status: 409, error: "This draft was edited by hand. Regenerating replaces those edits.", edited: true };

/**
 * Generate Draft and Regenerate. A topic's first draft counts against the brand's month, or on pricing v8 takes
 * `tasks` tasks; Regenerate never does, and asks first when the draft was edited by hand.
 */
export async function requestDraft(store: QuotaStore, ask: DraftAsk): Promise<DraftAnswer> {
  const b = ask.brief;
  if (b.status !== "approved" || !b.brief) return { ok: false, status: 409, error: "Approve the brief first." };
  const note = ask.note?.trim().slice(0, 300) || null;
  for (let round = 0; round < 2; round++) {
    const have = await store.draftFor(b.item_id);
    if (have) {
      if (have.status === "generating") return { ok: true, draftId: have.id, version: have.version, counted: false, started: false };
      if (have.status === "ready" && !ask.confirm && (await store.editedByHand(have))) return EDITED;
      const version = await store.regenerate(have.id, { brief_id: b.id, note });
      return { ok: true, draftId: have.id, version, counted: false, started: true };
    }
    if (ask.limit <= 0) return { ok: false, status: 429, error: "Your plan doesn't include drafts. They start on Starter." };
    // Pricing v8: the article's tasks first, handed back when no new draft came of it.
    const paid = ask.tasks && store.pay ? await store.pay(b.workspace_id, ask.tasks) : null;
    if (paid && !paid.ok) return { ok: false, status: 429, error: paid.error };
    const r = await store.take({ workspace_id: b.workspace_id, brand_id: b.brand_id, site_id: b.site_id, item_id: b.item_id, brief_id: b.id, period: ask.period, created_by: ask.userId ?? null }, ask.limit, ask.scope ?? "brand");
    if (paid?.ok && !(r.outcome === "created" && r.id)) await paid.giveBack();
    if (r.outcome === "full") return { ok: false, status: 429, error: fullMessage(ask) };
    if (r.outcome === "created" && r.id) return { ok: true, draftId: r.id, version: 1, counted: true, started: true };
    // "exists": another click made it a moment ago. Look again.
  }
  return { ok: false, status: 409, error: "This topic's draft changed while starting. Try again." };
}

/**
 * Write again: a finished article gets a new outline from the writer of today, and its article follows from that
 * (chainDraft with rewrite). The article stays as it is until then, so an outline that fails loses nothing. Null when
 * there's no finished article, or when its outline changed since (ready, not approved): requestDraft writes from the
 * outline there is. Never counted, and hand edits ask first.
 */
export async function requestRewrite(store: Pick<QuotaStore, "draftFor" | "editedByHand">, ask: Pick<DraftAsk, "brief" | "note" | "confirm">, replan: (note: string | null) => Promise<void>): Promise<DraftAnswer | null> {
  const have = await store.draftFor(ask.brief.item_id);
  if (have?.status !== "ready") return null;
  if (!ask.confirm && (await store.editedByHand(have))) return EDITED;
  if (ask.brief.status === "ready") return null;
  await replan(ask.note?.trim().slice(0, 300) || null);
  return { ok: true, draftId: have.id, version: have.version, counted: false, started: true };
}

// ─────────────── drafts only ───────────────
/** What the outline-to-draft step reads and writes (docs/drafts-plan.md, 3.1). */
export type ChainStore = {
  brief(id: string): Promise<(BriefRow & { created_by?: string | null }) | null>;
  /** Approve a ready outline. True only for the call that moved it, so two runs never start two drafts. */
  approve(id: string): Promise<boolean>;
  /** Keep why the draft didn't start on the outline, for the Write button to show with Try again. */
  note(id: string, error: string): Promise<void>;
  /** Queue the draft's job. */
  queue(draftId: string, version: number): Promise<void>;
};
export type ChainOut = { state: "started"; draftId: string } | { state: "skipped"; why: string } | { state: "stopped"; error: string };

/**
 * There's no brief to review: once the outline is written, the draft starts on its own. A topic that already has a
 * draft is left alone, so an outline written again never replaces someone's draft, unless the outline was made to
 * write that article again (rewrite, see requestRewrite). A draft the plan has no room for leaves the outline approved
 * with the reason, and Write draft tries again.
 */
export async function chainDraft(store: ChainStore, quota: QuotaStore, briefId: string, plan: { limit: number; period: string; scope?: "brand" | "workspace"; tasks?: number; rewrite?: boolean }): Promise<ChainOut> {
  const b = await store.brief(briefId);
  if (!b) return { state: "skipped", why: "gone" };
  if (b.status !== "ready" || !b.brief) return { state: "skipped", why: b.status };
  if (!plan.rewrite && (await quota.draftFor(b.item_id))) return { state: "skipped", why: "has a draft" };
  if (!(await store.approve(b.id))) return { state: "skipped", why: "moved" };
  const out = await requestDraft(quota, { brief: { ...b, status: "approved" }, limit: plan.limit, period: plan.period, scope: plan.scope, tasks: plan.tasks, userId: b.created_by ?? null, ...(plan.rewrite ? { note: b.note, confirm: true } : {}) });
  if (!out.ok) {
    await store.note(b.id, out.error);
    return { state: "stopped", error: out.error };
  }
  if (out.started) await store.queue(out.draftId, out.version);
  return { state: "started", draftId: out.draftId };
}
