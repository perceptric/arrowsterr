// Agentic Writer, the draft (docs/content-v2.md, "How one article is made", steps 5 to 7).
//   1. Sections: the intro, each H2 of the approved brief and the FAQ, written one at a time in the Brand Voice,
//      citing the research's sources. Each is saved as it lands.
//   2. Check: one pass over the whole draft that names every sentence the saved sources don't support; they are cut.
//      Links that point outside the sources, the brief's internal links and the brand's site are unlinked.
//   3. Modules: each interactive module the brief planned, built as one self-contained HTML block, checked,
//      retried once with the reason, then dropped if it still fails.
//   4. Save: the draft goes into docs (010_writer.sql), so the plain editor, Export and Publish work on it.
// Every step saves its output, so a killed job restarts where it stopped and never pays twice for a finished step.
// Pure: the database and the paid calls come in as `store` and `deps` (writerServer.ts), so tests run it offline.
import type { BriefRow, Outcome, PlannedModule, ResearchPack, SourcePage, WriterBrief, WriterContext } from "./writerBrief.ts";
import { draftPrefix, judgePrefix } from "./writerBrief.ts";
import { lintDraft, lintText, type Finding } from "./houseRules.ts";
import { values } from "./factAudit.ts";
import { scoreDraft } from "./draftScore.ts";
import type { PmNode } from "./docHtml.ts";
import { orSkip } from "./claudeRequest.ts";
import { applyFlow, cleanGain, flowPrompt, gainPrompt, GAIN_MIN, reviseAsks, reviseAudit, revisePrompt, SCORE_MIN, type FlowOut, type Gain } from "./writerFlow.ts";
import { CLAIM_METHOD, findingsFor, fixPrompt, lengthPrompt, mergeFindings, proofreadTitle, reviewPrompt, styleResult } from "./writerStyle.ts";
import { activeRules, claimMethod, EMPTY_SETTINGS, polishSystem, ruleOn, styleSystem } from "./writerSettings.ts";
import { allowedTerms } from "./houseLint.ts";
import { tidy } from "./tidy.ts";
import { applyEdits, auditSection, cleanEdits, polishLines, polishPrompt, proofDraft, type Proof } from "./writerPolish.ts";
import { personaText } from "./writerPersona.ts";
import { articlePrompt, articleSections, copied, rewordFixes, rewordPrompt } from "./writerSamples.ts";
import { modulePrompt, moduleStyle, validateModule, wrapModule, type Validation } from "./writerModules.ts";
import type { ImagesOut, MissingImage, PlacedImage } from "./writerImageTypes.ts";
import { splitSentences } from "./sentences.ts";
import { linkKey, onSite, trimLinks } from "./linkBudget.ts";
import { buildTemplate, isTemplate, specPrompt, specSchema, type TextBlock as TemplateBlock } from "./interactiveTemplates.ts";
import { kindLabel } from "./moduleCatalog.ts";

// ─────────────── shapes ───────────────
export type BlockType = "p" | "h3" | "ul" | "ol" | "quote" | "table";
export type Block = { type: BlockType; text: string; items: string[]; rows: string[][] };
export type Section = { key: string; h2: string; blocks: Block[] };
/** A module as the draft built it. text is a template's plain version (interactiveTemplates.ts), which goes in the
 * article right after the block. */
export type ModuleState = { status: "ok" | "retry" | "dropped"; attempts: number; html: string | null; error: string | null; text?: TemplateBlock[] };
/** The fact check's result: lines it cut, lines it repaired from the sources, links it took out, and the lint after. */
export type Checked = { sections: Section[]; cut: { id: string; why: string }[]; unlinked: number; fixed?: { id: string; before: string; after: string; why: string }[]; lint?: number };
/** The score round before the fact check (writerFlow.ts): the score and the gain, what each section was asked to change,
 * and how far the revise got. after is the score once the revise is done. */
export type Review = { score: number; fixes: string[]; gain: Gain | null; asks: [number, string[]][]; next: number; revised: string[]; blocked: { key: string; why: string }[]; after?: number; done?: boolean };
/** A line the style passes changed or flagged, by its claim id (claimLines). */
export type StyleNote = { id: string; rule: string; before: string; after: string | null };
export type Styled = {
  sections: Section[];
  fixed: StyleNote[];
  left: StyleNote[];
  proofread: string[];
  title?: string; // the H1 after the proofread, when its count changed
  findings?: Finding[]; // while the fixes run: what the lint and review found
  next?: number; // while the fixes run: the next section to fix
  /** 1: fixing what the lint and review found. 2: fixing what the lint still finds after round 1. 3: fixes done. */
  round?: 1 | 2 | 3;
  /** The sentence-length round (Phase 2b): the next section to fix, and whether it's done. */
  lengthNext?: number;
  lengthDone?: boolean;
  /** The polish pass (writerPolish.ts): edits kept, and edits the fact audit or the lint refused. */
  polish?: { applied: StyleNote[]; refused: { id: string; why: string }[] } | null;
  /** Fixes code made with no AI (tidy.ts): quotes, a repeated adverb, long paragraphs split. */
  tidied?: string[];
  /** Sections a rewrite was refused for, with the fact audit's reasons. */
  blocked?: { key: string; why: string }[];
  /** The proof on the finished draft: Ship, or Hold with the reasons. */
  proof?: Proof;
  /** The flow pass over the whole draft (writerFlow.ts), and the sections after it, which the style passes start from. */
  flow?: FlowOut | null;
  base?: Section[];
  /** The score round between the style passes and the fact check. */
  review?: Review;
  /** The score (draftScore.ts) on the finished draft. */
  score?: number;
  /** Written from the brand's sample articles (writerSamples.ts): the style passes, the score round and the lint don't apply. */
  samples?: boolean;
  /** Lines that repeated a sample and were reworded or cut. */
  copied?: { id: string; why: string }[];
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
  sections: (Section | null)[];
  checked: Checked | null;
  check_at: string | null;
  modules: (ModuleState | null)[];
  /** The sections after the style passes (docs/agentic-writing.md, section 6), with what they could not clear. */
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
  writeSection(prefix: string, prompt: string): Promise<unknown>;
  /** The whole article as Markdown, for a brand that writes from sample articles (writerSamples.ts). */
  writeArticle?: (prefix: string, prompt: string) => Promise<string>;
  /** New words for lines that repeat a sample (REWORD_SCHEMA). Without it, those lines are cut. */
  reword?: (prefix: string, prompt: string) => Promise<unknown>;
  /** The flow pass over the whole draft (FLOW_SCHEMA). Without it, the style passes start from the sections as written. */
  flow?: (prefix: string, prompt: string) => Promise<unknown>;
  /** The fact check, by the judge, reading the source pages at length (judgePrefix). */
  check(prefix: string, prompt: string): Promise<unknown>;
  /** The information gain check, by the judge (GAIN_SCHEMA). Without it, only the score decides the revise. */
  gain?: (prefix: string, prompt: string) => Promise<unknown>;
  /** The style review and fix (writerStyle.ts), with the writing skills as a cached system prompt. Without them, only the lint runs. */
  styleReview?: (prefix: string, prompt: string, system?: string) => Promise<unknown>;
  styleFix?: (prefix: string, prompt: string, system?: string) => Promise<unknown>;
  /** The polish pass (writerPolish.ts): voice check and copyedit, as line edits. Without it, the pass is skipped. */
  polish?: (prefix: string, prompt: string, system?: string) => Promise<unknown>;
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

// ─────────────── the plan ───────────────
export type SectionPlan = { key: string; kind: "intro" | "h2" | "faq"; h2: string; points: string[]; h3: { title: string; points: string[] }[]; sources: number[]; cta: boolean; job?: string; facts?: string[]; words?: number; gaps?: string[] };

/** The sections to write, in order: the intro, each H2 of the outline, and the FAQ when the brief has questions. */
export function planSections(b: WriterBrief): SectionPlan[] {
  // With cards (Draft and Write, Phase 1), each section takes its card's job, points, notes, words and gaps.
  const card = (key: string) => b.cards?.find((c) => c.key === key);
  const fromCard = (key: string) => {
    const c = card(key);
    return c ? { job: c.job, facts: c.facts, words: c.words, gaps: c.gaps, ...(c.points.length ? { points: c.points } : {}) } : {};
  };
  const h2 = b.outline.map((p, i) => ({ key: `h2-${i}`, kind: "h2" as const, h2: p.h2, points: p.points, h3: p.h3, sources: p.sources, cta: false, ...fromCard(`h2-${i}`) }));
  const ctaAt = h2.findIndex((s) => b.cta.where && s.h2.toLowerCase() === b.cta.where.toLowerCase());
  if (h2.length && b.cta.text) h2[ctaAt >= 0 ? ctaAt : h2.length - 1].cta = true;
  return [
    { key: "intro", kind: "intro", h2: "", points: [b.angle, b.searchIntent].filter(Boolean), h3: [], sources: b.outline[0]?.sources ?? [], cta: false, ...fromCard("intro") },
    ...h2,
    ...(b.faqs.length ? [{ key: "faq", kind: "faq" as const, h2: FAQ, points: b.faqs.map((f) => `${f.question} ${f.answer}`), h3: b.faqs.map((f) => ({ title: f.question, points: [f.answer] })), sources: [], cta: false, ...(b.notes ? { facts: faqFacts(b) } : {}) }] : []),
  ];
}

const FAQ_NOTES = 2; // fact notes per question
const FAQ_FACTS = 12; // fact notes for the whole FAQ
const FAQ_HITS = 2; // shared words a note needs with a question and its answer
const FAQ_WORD = 3; // words longer than this count
// Anything between words: matches the ", " in "price, plans", rejects "price".
const NON_WORD = /[^\p{L}\p{N}]+/u;

/** The fact notes each FAQ answer can use: the notes that share the most words with its question and brief answer. */
export function faqFacts(b: Pick<WriterBrief, "faqs" | "notes">): string[] {
  const words = (t: string) => new Set(t.toLowerCase().split(NON_WORD).filter((w) => w.length > FAQ_WORD));
  const notes = (b.notes ?? []).map((n) => ({ id: n.id, w: words(`${n.fact} ${n.quote}`) }));
  const picks = b.faqs.flatMap((f) => {
    const q = [...words(`${f.question} ${f.answer}`)];
    return notes
      .map((n) => ({ id: n.id, hits: q.filter((w) => n.w.has(w)).length }))
      .filter((x) => x.hits >= FAQ_HITS)
      .sort((x, y) => y.hits - x.hits)
      .slice(0, FAQ_NOTES)
      .map((x) => x.id);
  });
  return [...new Set(picks)].slice(0, FAQ_FACTS);
}

/** The brief, as the writer reads it. */
export function briefText(b: WriterBrief, notes: string): string {
  return [
    `The approved brief:`,
    `H1: ${b.h1}`,
    `Search intent: ${b.searchIntent}`,
    `Reader: ${b.reader}`,
    `Angle: ${b.angle}`,
    b.job ? `The reader's job: after reading, they will ${b.job.replace(/^to\s+/i, "")}` : "",
    b.pov ? `Point of view to argue: ${b.pov}` : "",
    b.leadingWord ? `The idea the article hangs on: "${b.leadingWord}"` : "",
    b.shape?.picked ? `Shape: ${b.shape.picked}` : "",
    `Length: about ${b.wordTarget} words in all.`,
    `Outline:\n${b.outline.map((p) => `## ${p.h2} [sources ${p.sources.join(", ") || "none"}]\n${p.points.map((x) => `- ${x}`).join("\n")}${p.h3.map((h) => `\n### ${h.title}\n${h.points.map((x) => `- ${x}`).join("\n")}`).join("")}`).join("\n")}`,
    b.entities.length ? `Name these: ${b.entities.join(", ")}` : "",
    b.gaps.length ? `What the top pages miss, which this article covers:\n${b.gaps.map((g) => `- ${g}`).join("\n")}` : "",
    b.internalLinks.length ? `Internal links:\n${b.internalLinks.map((l) => `- "${l.anchor}" → ${l.url} (under ${l.where})`).join("\n")}` : "",
    b.cta.text ? `Call to action: ${b.cta.text}` : "",
    b.modules.length ? `Interactive modules (built separately, don't write them): ${b.modules.map((m) => `${m.title} after "${m.placement}"`).join("; ")}` : "",
    b.examples?.length
      ? `Featured examples (each one's section says its sentence near the start, and uses its facts and its own page):\n${b.examples.map((e) => `- ${e.name} (${e.url}): "${e.opener}"${e.facts.length ? ` Facts: ${e.facts.join(" ")}` : ""}${e.sources.length ? ` [sources ${e.sources.join(", ")}]` : ""}`).join("\n")}`
      : "",
    b.checks?.length ? `Not confirmed by the sources, so never state these as fact:\n${b.checks.map((c) => `- ${c}`).join("\n")}` : "",
    b.images?.length ? `Images (made separately, don't describe them as missing): ${b.images.map((m) => `${m.kind ?? "image"} under "${m.placement}"`).join("; ")}` : "",
    notes ? `The editor's notes:\n${notes}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

// ─────────────── step 1: sections ───────────────
const S = { type: "string" } as const;
export const SECTION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["blocks"],
  properties: {
    blocks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["type", "text", "items", "rows"],
        properties: { type: { type: "string", enum: ["p", "h3", "ul", "ol", "quote", "table"] }, text: S, items: { type: "array", items: S }, rows: { type: "array", items: { type: "array", items: S } } },
      },
    },
  },
};

/** Characters of the draft so far that each section reads, from the end. */
export const DRAFT_SO_FAR = 16_000;

/** before: the sections written so far (one, or none for a section written alone). */
export function sectionPrompt(plan: SectionPlan[], i: number, b: WriterBrief, sources: SourcePage[], before: Section[] | Section | null, note: string | null): string {
  const s = plan[i];
  const words = Math.round(b.wordTarget / Math.max(1, plan.filter((p) => p.kind === "h2").length + 0.6));
  // With fact notes, the section's facts are its card's notes, each with its source's URL; nothing else counts.
  const notes = (b.notes ?? []).filter((n) => s.facts?.includes(n.id));
  const cite = b.notes
    ? notes.length
      ? `${notes.map((n) => `${n.id}: ${n.fact} Quote: "${n.quote}" Source: ${sources[n.source - 1]?.url ?? ""}`).join("\n")}\nUse only these facts in this section, plus the brand facts above for what the brand itself offers. A number, price, date or claim about a named product that isn't in them stays out.`
      : "No fact notes for this section: write it without numbers, prices, dates or claims about named products. What the brand itself offers may come from the brand facts above."
    : s.sources.length
      ? s.sources.map((n) => `[${n}] ${sources[n - 1]?.url ?? ""}`).join("\n")
      : "any source above that backs a claim";
  const links = b.internalLinks.filter((l) => l.where && s.h2 && l.where.toLowerCase() === s.h2.toLowerCase());
  const example = s.kind === "h2" ? exampleFor(b, s.h2) : null;
  const what =
    s.kind === "intro"
      ? `Write the intro: 2 or 3 short paragraphs, about ${Math.min(180, Math.round(words / 2))} words. Open on the reader's real task or situation, in second person ("If the task you want to hand off is...", "You have five minutes before..."), never with a definition, a statistic or a scene-setting cliché. Say what it costs them to get it wrong and what the right choice depends on when there is one. When one example would carry the whole article, introduce one realistic reader by their role and place, and say it's a made-up example. Then say what this article covers or judges each option on. Use the keyword naturally. No heading.`
      : s.kind === "faq"
        ? `Write the FAQ section "${s.h2}": each question as an h3 block, followed by a 2 to 4 sentence answer as a p block.\nQuestions:\n${s.h3.map((h) => `- ${h.title} (${h.points[0] ?? ""})`).join("\n")}`
        : `Write the section "${s.h2}", about ${s.words ?? words} words. Don't repeat the H2 itself.${s.job ? `\nIts job: ${s.job}` : ""}\nKey points:\n${s.points.map((p) => `- ${p}`).join("\n")}${s.h3.length ? `\nH3s (as h3 blocks, in order): ${s.h3.map((h) => `${h.title} (${h.points.join("; ")})`).join(" | ")}` : ""}`;
  const so = (Array.isArray(before) ? before : before ? [before] : []).map(sectionPlain).join("\n\n");
  const sofar = so.length > DRAFT_SO_FAR ? `… ${so.slice(-DRAFT_SO_FAR)}` : so;
  return `${what}

The article's sections, for flow: ${plan.map((p) => (p.kind === "intro" ? "Intro" : p.h2)).join(" → ")}
${sofar ? `The draft so far. Build on it: never repeat a point, example, fact, definition or opening move it already uses, and pick up where it leaves off.\n${sofar}\n` : ""}
Facts come from:
${cite}
${example ? `This section features ${example.name} (${example.url}). Use its facts and its own page and pricing page (source ${example.sources.join(", ") || "above"}), and link to it once.${s.h3.some((h) => /^pros$/i.test(h.title)) ? `
Write it the way the best comparison pages do:
- Under "Overview": open with a short scene from the reader's day where ${example.name} helps (second person, 1 or 2 sentences, concrete: a call, a lead, a deadline). Then what it does in that moment, who it fits, and who should skip it or look elsewhere. Work in this sentence where it reads best: "${example.opener}"
- Under "Pros": a ul of exactly 3 items, each starting with "✅ " and naming a concrete thing a team can do.
- Under "Cons": a ul of exactly 2 items, each starting with "❌ " and naming a real limit (setup, cost model, missing feature) with what it means for the reader's day.
- Where the sources support it, compare it with another option in the list by name.
- Under "Pricing": a ul, one plan per item: "[Plan] — [price and unit], [billing terms]." Only plans and prices the sources state; when they state none, one item saying pricing is on request or not published.
- No hype words ("robust", "seamless", "game-changing", "powerful"). Same plain, fair tone for every option, the brand included.` : ` Open it in a way no other section does, and say this near the start: "${example.opener}" Then walk the reader through it.`}\n` : ""}${links.length ? `Put these internal links in naturally: ${links.map((l) => `[${l.anchor}](${l.url})`).join(", ")}\n` : ""}${s.cta ? `End the section with the call to action: ${b.cta.text}\n` : ""}${note ? `The editor asked for this change: ${note}\n` : ""}
Rules:
- Write in the Brand Voice and the voice sample above, and follow every house rule. Plain words, no filler, no "in today's fast-paced world", no "delve".
- Blocks: p (a paragraph), h3, ul or ol (items), quote, table (rows; the first row is the header). Fill only the field the block uses; leave the others empty.
- Inline formatting: **bold** for a few key terms, and links as [anchor](url).
- Most sentences have no link. Link a source only for a statistic, a price or a direct quote, at most once in this section and never to a site the draft already links to: [anchor](source url), on the 2 to 5 words that hold the number or the quote, never a whole clause. Any other fact is stated plainly, with its source named in words where that helps the reader. Advice, definitions and common knowledge never get a link. Use only the source URLs above.
- Never invent numbers, quotes, studies or product details. If the sources don't say it, leave it out.
- Never write "we tested", "we tried" or "our favorite" unless the brand facts say the team did. Say how you know instead: the help docs, the pricing page, user reviews.
- When the intro has an example reader, bring them back where it helps, with no new facts about a real company.
- Under a heading that isn't a question, never open with "Yes" or "No".
- Short paragraphs: 1 to 3 sentences.
- Lists: whenever you give three or more parallel things (options, features, tips, criteria, mistakes, pros, cons), put them in a ul block, one per item; steps in order and rankings go in an ol block. Never run them together in a paragraph. List items are plain sentences with no bold lead-in label.
- Comparisons of several options on the same points go in a table block.`;
}

/** The featured example a section is about: its name appears in the H2. Longest name first, so "HubSpot CRM" beats "HubSpot". */
export function exampleFor(b: Pick<WriterBrief, "examples">, h2: string) {
  const key = h2.toLowerCase();
  return [...(b.examples ?? [])].sort((x, y) => y.name.length - x.name.length).find((e) => e.name && key.includes(e.name.toLowerCase())) ?? null;
}

// ─────────────── step 2: check ───────────────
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

export function checkPrompt(sections: Section[], method = CLAIM_METHOD): string {
  return `${method ? `${method}\n\n` : ""}Check this draft against the numbered sources above. A claim is supported when a source above says it, or it is common knowledge, or it is the brand describing itself in the Brand Voice.

List the id of every sentence, list item or table row that makes a claim the sources don't support: a number, a fact, a quote, a study, a product detail or a link to a page that doesn't say it. Opinions, advice, transitions and questions are fine, and so is a made-up example the text calls an example, as long as it says nothing about a real company. When in doubt about a number, name it.

For each one, give fix: the line rewritten so a source page above supports every part of it. Read the page itself, not only the notes: correct the number, name or detail to what the page says, or soften the claim to what it does say. Keep a link the line already has, pointed at that page, and never add one. Keep the line's job in its paragraph, its length and the house rules. Leave fix empty when no page supports any version of the line; it is then cut.

The draft (id: text, with links as <url>):
${claimLines(sections)
  .map((l) => `${l.id}: ${stripLinks(l.text)}`)
  .join("\n")}

Reply with cut: [{id, why, fix}], and an empty list when everything is supported.`;
}

/**
 * Repair or cut what the check named, and unlink every link that isn't a saved source, an internal link or the
 * brand's site. A repair is kept when every value it adds is in the sources (corpus) and the house lint finds no more
 * in it than in the line it replaces (style false: the house style doesn't apply); otherwise the line is cut.
 */
export function applyCheck(sections: Section[], named: { id: string; why: string; fix?: string }[], allowed: { urls: string[]; domain: string }, opts: { corpus?: string; allow?: string[]; style?: boolean } = {}): Checked {
  const have = new Set(values(opts.corpus ?? ""));
  const repairs = new Map<string, string>();
  const fixed: NonNullable<Checked["fixed"]> = [];
  const repairOf = (id: string, old: string, inList: boolean): string | null => {
    const c = named.find((x) => x.id === id);
    const fix = c?.fix?.trim();
    if (!c || !fix || fix === old) return null;
    const before = new Set(values(old));
    if (values(fix).some((v) => !before.has(v) && !have.has(v))) return null;
    if (opts.style !== false && lintText(fix, { inList, allow: opts.allow }).length > lintText(old, { inList, allow: opts.allow }).length) return null;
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
            const kept = sentences(b.text).flatMap((t, k) => (ids.has(`${si}.${bi}.${k}`) ? [repairOf(`${si}.${bi}.${k}`, t, false)].filter((x): x is string => x !== null) : [t]));
            return kept.length ? { ...b, text: fix(kept.join(" ")) } : null;
          }
          if (b.type === "ul" || b.type === "ol") {
            const items = b.items.flatMap((t, k) => (ids.has(`${si}.${bi}.i${k}`) ? [repairOf(`${si}.${bi}.i${k}`, t, true)].filter((x): x is string => x !== null) : [t])).map(fix);
            return items.length ? { ...b, items } : null;
          }
          if (b.type === "table") {
            const rows = b.rows.filter((_, k) => k === 0 || !ids.has(`${si}.${bi}.r${k}`)).map((r) => r.map(fix));
            return rows.length > 1 ? { ...b, rows } : null;
          }
          return { ...b, text: fix(b.text) };
        })
        .filter((b): b is Block => b !== null),
    }))
    // An h3 left with nothing under it goes too.
    .map((s) => ({ ...s, blocks: s.blocks.filter((b, i, all) => b.type !== "h3" || (all[i + 1] && all[i + 1].type !== "h3")) }))
    .filter((s) => s.key === "intro" || s.blocks.length);
  return { sections: out, cut: named.filter((c) => !repairs.has(c.id)).map((c) => ({ id: c.id, why: c.why })), unlinked, fixed };
}

// ─────────────── the doc ───────────────
type PMNode = { type: string; attrs?: Record<string, unknown>; content?: PMNode[]; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[] };

/** Text with **bold**, *italic* and [links](url) as editor text nodes. */
export function inlineNodes(text: string): PMNode[] {
  const out: PMNode[] = [];
  const re = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*/g;
  let at = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > at) out.push({ type: "text", text: text.slice(at, m.index) });
    if (m[1] !== undefined) out.push({ type: "text", text: m[1], marks: [{ type: "link", attrs: { href: m[2], target: "_blank", rel: "noopener noreferrer nofollow" } }] });
    else if (m[3] !== undefined) out.push({ type: "text", text: m[3], marks: [{ type: "bold" }] });
    else out.push({ type: "text", text: m[4], marks: [{ type: "italic" }] });
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push({ type: "text", text: text.slice(at) });
  return out.filter((n) => n.text);
}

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
      return b.items.length ? [{ type: b.type === "ul" ? "bulletList" : "orderedList", ...(b.type === "ol" ? { attrs: { start: 1 } } : {}), content: b.items.map((i) => ({ type: "listItem", content: [para(i)] })) }] : [];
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
export const sectionNodes = (s: Section): PMNode[] => [...(s.h2 ? [heading(2, s.h2)] : []), ...s.blocks.flatMap(blockNodes)];

/**
 * The plan for writing one section of the Library grid: the intro, or the brief's section with this H2. A section
 * the writer added or renamed has no plan in the brief, so it gets one from its H2, put where it sits in the article.
 * Points the writer edited on the review screen replace the brief's.
 */
export function cellPlan(b: WriterBrief, part: { kind: "intro" } | { kind: "section"; h2: string; index: number }, points?: string[]): { plan: SectionPlan[]; i: number } {
  const plan = planSections(b);
  const withPoints = (list: SectionPlan[], i: number) => ({ plan: points?.length ? list.map((x, k) => (k === i ? { ...x, points } : x)) : list, i });
  if (part.kind === "intro") return withPoints(plan, 0);
  const key = (x: string) => x.toLowerCase().replace(/\s+/g, " ").trim();
  const i = plan.findIndex((x) => x.kind !== "intro" && key(x.h2) === key(part.h2));
  if (i >= 0) return withPoints(plan, i);
  const at = Math.min(plan.length, part.index + 1);
  const made: SectionPlan = { key: `cell-${part.index}`, kind: "h2", h2: part.h2, points: [], h3: [], sources: [], cta: false };
  return withPoints([...plan.slice(0, at), made, ...plan.slice(at)], at);
}

const plainOf = (b: Block) => (b.type === "table" ? b.rows.map((r) => r.join(" ")).join(" ") : b.type === "ul" || b.type === "ol" ? b.items.join(" ") : b.text);
// Links and bold or italic marks: matches "[Acme](https://acme.com)" and "**fast**", rejects "Acme".
const MARKS = /\[([^\]]+)\]\([^)]+\)|\*\*?([^*]+)\*\*?/g;
const inlinePlain = (t: string) => t.replace(MARKS, (_, a?: string, b?: string) => a ?? b ?? "").replace(/\s+/g, " ").trim();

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
export const sectionPlain = (s: Section) => [s.h2, ...s.blocks.map(plainOf)].filter(Boolean).join("\n\n").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*?/g, "");
const countWords = (s: string) => s.split(/\s+/).filter(Boolean).length;

type DraftImages = { placed: PlacedImage[]; missing: MissingImage[]; featured: PlacedImage | null };
const keyOf = (x: string) => x.toLowerCase().replace(/\s+/g, " ").trim();

/** An image the draft made, as an editor node. */
export const imageNode = (m: PlacedImage): PMNode => ({ type: "image", attrs: { src: m.src, alt: m.alt, title: m.caption ?? null } });

/** An image the draft couldn't make, as a note where it goes: "Add screenshot: ..." with the page and the reason. */
export const missingNote = (m: MissingImage): PMNode => ({ type: "note", content: [{ type: "text", text: `Add ${m.kind === "screenshot" ? "screenshot" : "image"}: ${m.shows}${m.url && !m.shows.includes(m.url) ? ` (${m.url})` : ""}. ${m.reason}` }] });

/**
 * The finished draft as the editor's document: sections in order, each section's images after its first paragraph,
 * each module after its H2. With images made, the brief's image notes give way to the images and to notes for the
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
  const moduleNodes = (m: { html: string; text?: TemplateBlock[] }): PMNode[] => [{ type: "embed", attrs: { html: m.html } }, ...(m.text ?? []).flatMap((t) => blockNodes({ ...t, rows: [] }))];
  const droppedNote = (m: { module: PlannedModule; error: string }): PMNode => ({ type: "note", content: [{ type: "text", text: `Add ${kindLabel(m.module.type).toLowerCase()}: ${m.module.title}. ${m.error}`.trim() }] });
  const content: PMNode[] = [];
  const placed = new Set<number>();
  for (const s of sections) {
    const where = keyOf(s.key === "intro" ? "intro" : s.h2);
    if (s.h2) content.push(heading(2, s.h2));
    const blocks = s.blocks.flatMap(blockNodes);
    const pics = images ? [...images.placed.filter((m) => keyOf(m.placement) === where).map(imageNode), ...images.missing.filter((m) => keyOf(m.placement) === where).map(missingNote)] : [];
    // Older briefs' images have no kind: they stay notes either way.
    const notes = images ? imageNotes({ images: (b.images ?? []).filter((m) => !m.kind) }, s.key === "intro" ? "" : s.h2) : imageNotes(b, s.key === "intro" ? "" : s.h2);
    const first = blocks.findIndex((n) => n.type === "paragraph");
    if (pics.length && first >= 0) blocks.splice(first + 1, 0, ...pics);
    else blocks.push(...pics);
    content.push(...blocks, ...notes);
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

/** Claude's section, cleaned: known block types only, empty blocks dropped. */
export function cleanSection(x: unknown, plan: SectionPlan): Section {
  const o = (x && typeof x === "object" ? x : {}) as { blocks?: unknown };
  const blocks = (Array.isArray(o.blocks) ? o.blocks : [])
    .map((r) => (r && typeof r === "object" ? (r as Record<string, unknown>) : {}))
    .filter((r) => ["p", "h3", "ul", "ol", "quote", "table"].includes(String(r.type)))
    .map((r) => ({
      type: r.type as BlockType,
      text: str(r.text, 4000),
      items: (Array.isArray(r.items) ? r.items : []).map((i) => str(i, 1000)).filter(Boolean).slice(0, 30),
      rows: (Array.isArray(r.rows) ? r.rows : []).map((row) => (Array.isArray(row) ? row.map((c) => str(c, 400)).slice(0, 8) : [])).filter((row) => row.length).slice(0, 30),
    }))
    .filter((b) => b.text || b.items.length || b.rows.length);
  return { key: plan.key, h2: plan.h2, blocks };
}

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
  // From sample articles or from the rules: a draft keeps the way it started, even when the setting changes midway.
  const samples = d.styled ? (d.styled.samples ? (ctx.samples ?? []) : null) : deps.writeArticle ? (ctx.samples ?? null) : null;
  // The stable start of every call for this draft, cached by Claude: the brand, the research and the brief.
  const start0 = draftPrefix(ctx, pack, sources, brief);
  const prefix = samples ? start0 : `${start0}\n\n${briefText(brief, b.notes)}`;
  // The judge reads the source pages at length, for the fact check's repairs and the information gain check.
  const judge = judgePrefix(ctx, pack, sources, brief);
  // Everything a new value may come from: the pages, the notes and the brand facts.
  const corpus = [...sources.map((p) => p.body), ...(brief.notes ?? []).flatMap((n) => [n.fact, n.quote]), ctx.profile ?? ""].join("\n");
  const plan = planSections(brief);
  const save = async (patch: Partial<DraftRow>) => {
    await store.update(id, patch);
    d = { ...d!, ...patch };
    saved = true;
  };
  // Read once a turn, and only when the images or the doc are reached.
  const workspaceId = d.workspace_id;
  const agent: { on?: Promise<boolean> } = {};
  const visualAgent = () => (agent.on ??= deps.visuals ? deps.visuals.on(workspaceId) : Promise.resolve(false));

  // From samples: the whole article in one go, then new words for any line that repeats a sample. The style passes and
  // the score round below don't run.
  if (samples && deps.writeArticle && !d.styled?.done) {
    let st = d.styled;
    if (!st) {
      const secs = articleSections(await deps.writeArticle(prefix, articlePrompt(brief, ctx.brand.name, b.notes, d.note)), brief);
      if (secs.length < 2) throw new Error("The article came back without its sections.");
      st = { samples: true, sections: secs, fixed: [], left: [], proofread: [] };
      await save({ sections: secs, styled: st, step: "style" });
    }
    let secs = st.sections;
    const notes: NonNullable<Styled["copied"]> = [];
    const hits = copied(secs, samples);
    if (hits.length) {
      if (over()) return later;
      const fixes = rewordFixes(deps.reword ? await orSkip(deps.reword(prefix, rewordPrompt(secs, hits))) : null, hits);
      const all = secs.flatMap((s) => s.blocks.flatMap((x) => [x.text, ...x.items, ...x.rows.flat()])).join("\n");
      const allowed = { urls: linksIn(all), domain: ctx.brand.domain };
      secs = applyCheck(secs, fixes, allowed, { corpus: all, style: false }).sections;
      // A new wording that still repeats a sample goes.
      const again = copied(secs, samples);
      if (again.length) secs = applyCheck(secs, again.map((h) => ({ id: h.id, why: h.title })), allowed, { style: false }).sections;
      notes.push(...fixes.map((f) => ({ id: f.id, why: f.why })));
    }
    await save({ styled: { ...st, sections: secs, copied: notes, done: true }, step: "check" });
  }

  // Step 1: sections, one call each, saved one by one.
  const sections = [...d.sections];
  for (let i = 0; !samples && i < plan.length; i++) {
    if (sections[i]) continue;
    if (over()) return later;
    const raw = await deps.writeSection(prefix, sectionPrompt(plan, i, brief, sources, sections.slice(0, i).filter((x): x is Section => Boolean(x)), d.note));
    sections[i] = cleanSection(raw, plan[i]);
    await save({ sections, step: i === plan.length - 1 ? "style" : "sections" });
  }
  // The passes below keep every link they find, so the spare ones go before them, and again after the fact check.
  const trim = (list: Section[]) => (!samples && ruleOn(ctx.settings ?? EMPTY_SETTINGS, "links") ? trimLinks(list, { domain: ctx.brand.domain, examples: brief.examples, sources: brief.research.sources.map((s) => s.url) }).sections : list);
  const written = trim(sections.filter((s): s is Section => Boolean(s)));

  // Step 2: the style passes (docs/zippie-skills-plan.md, section 2). The lint is free; the review is one call; each
  // section with findings is rewritten once and saved as it lands, so a turn that runs out of time picks up at the
  // next section. Round 2 rewrites only what the lint still finds. Then code tidies, the polish call returns line
  // edits, and every rewrite and edit passes the fact audit or is thrown away.
  const examples = brief.examples ?? [];
  const allow = allowedTerms([b.keyword, ...examples.map((e) => e.name)]);
  // The brand's Writer settings: the rules it follows and the writing skills its editors use (writerSettings.ts).
  const settings = ctx.settings ?? null;
  const ruleIds = activeRules(settings).map((r) => r.id);
  const wanted = (f: { rule: string }) => !settings || ruleOn(settings, f.rule);
  const systems = settings ? { style: styleSystem(settings), polish: polishSystem(settings), claims: claimMethod(settings) } : null;
  const names = [ctx.brand.name, ...examples.map((e) => e.name)].filter(Boolean);
  const planOf = (sec: Section) => plan.find((p) => p.key === sec.key) ?? { key: sec.key, kind: "h2" as const, h2: sec.h2, points: [], h3: [], sources: [], cta: false };
  if (!d.styled?.done) {
    let st: Styled = d.styled ?? { sections: written, fixed: [], left: [], proofread: [] };
    // The flow pass: one read of the whole draft for repeats, openers, seams and clashes. The style passes start
    // from what it leaves.
    if (st.flow === undefined) {
      let flow: FlowOut | null = null;
      let base = written;
      if (deps.flow) {
        if (over()) return later;
        const out = applyFlow(written, await orSkip(deps.flow(prefix, flowPrompt(written))), { names, allow });
        base = out.sections;
        flow = { applied: out.applied.slice(0, 60), refused: out.refused.slice(0, 60), cut: out.cut };
      }
      st = { ...st, sections: base, base, flow };
      await save({ styled: st });
    }
    const start = st.base ?? written;
    if (!st.findings) {
      const lint = lintDraft(start, examples, allow).filter(wanted);
      let review: unknown = null;
      if (deps.styleReview) {
        if (over()) return later;
        review = await orSkip(deps.styleReview(prefix, reviewPrompt(claimLines(start).map((l) => ({ id: l.id, text: stripLinks(l.text) })), lint, { sample: ctx.sample ?? "", examples, rules: ruleIds }), systems?.style));
      }
      st = { ...st, findings: mergeFindings(lint, review, new Set(claimLines(start).map((l) => l.id))), next: 0, round: 1 };
      await save({ styled: st });
    }
    // The fix rounds. Each section's rewrite is kept only when the fact audit passes.
    while ((st.round ?? 1) < 3) {
      const base = st.round === 2 ? st.sections : start;
      const findings = st.findings ?? [];
      const out = [...st.sections];
      for (let si = st.next ?? 0; si < base.length; si++) {
        const mine = findingsFor(findings, si);
        if (mine.length && deps.styleFix) {
          if (over()) return later;
          const sec = base[si];
          const raw = await orSkip(deps.styleFix(prefix, fixPrompt(sec, mine, { sample: ctx.sample ?? "", opener: sec.h2 ? exampleFor(brief, sec.h2)?.opener : undefined }), systems?.style));
          const fixed = cleanSection(raw, planOf(sec));
          const audit = fixed.blocks.length ? auditSection(sec, fixed, names) : { status: "BLOCK" as const, reasons: ["the rewrite came back empty"] };
          if (audit.status !== "BLOCK") out[si] = fixed;
          else st = { ...st, blocked: [...(st.blocked ?? []), { key: sec.key, why: audit.reasons.join("; ") }].slice(-50) };
        }
        st = { ...st, sections: out, next: si + 1 };
        await save({ styled: st });
      }
      // Code's own fixes, then what the lint still finds goes to round 2.
      const tidied = tidy(out);
      st = { ...st, sections: tidied.sections, tidied: [...(st.tidied ?? []), ...tidied.notes].slice(-100) };
      const left = lintDraft(tidied.sections, examples, allow).filter(wanted);
      st = st.round === 1 && left.length && deps.styleFix ? { ...st, round: 2, findings: left, next: 0 } : { ...st, round: 3, next: 0 };
      await save({ styled: st });
    }
    // The sentence-length round: what the lint still finds about sentence length, fixed section by section with a
    // prompt that changes nothing else. Each rewrite passes the fact audit or is thrown away.
    if (!st.lengthDone) {
      const out = [...st.sections];
      const findings = lintDraft(out, examples, allow).filter((f) => f.rule === "sentences" && wanted(f));
      const lines = new Map(claimLines(out).map((l) => [l.id, l.text]));
      for (let si = st.lengthNext ?? 0; si < out.length; si++) {
        const mine = findingsFor(findings, si);
        if (mine.length && deps.styleFix) {
          if (over()) return later;
          const sec = out[si];
          const raw = await orSkip(deps.styleFix(prefix, lengthPrompt(sec, mine.map((f) => ({ ...f, text: lines.get(f.id) ?? "" }))), systems?.style));
          const fixed = cleanSection(raw, planOf(sec));
          const audit = fixed.blocks.length ? auditSection(sec, fixed, names) : { status: "BLOCK" as const, reasons: ["the rewrite came back empty"] };
          if (audit.status !== "BLOCK" && lintDraft([fixed], [], allow).length <= lintDraft([sec], [], allow).length) out[si] = fixed;
          else if (audit.status === "BLOCK") st = { ...st, blocked: [...(st.blocked ?? []), { key: sec.key, why: audit.reasons.join("; ") }].slice(-50) };
        }
        st = { ...st, sections: out, lengthNext: si + 1 };
        await save({ styled: st });
      }
      const tidied = tidy(out);
      st = { ...st, sections: tidied.sections, tidied: [...(st.tidied ?? []), ...tidied.notes].slice(-100), lengthDone: true };
      await save({ styled: st });
    }
    // The polish pass: one call, line edits, each audited.
    if (st.polish === undefined) {
      let polish: Styled["polish"] = null;
      let sections = st.sections;
      if (deps.polish) {
        if (over()) return later;
        const lines = polishLines(sections);
        const raw = await orSkip(deps.polish(prefix, polishPrompt(lines, { persona: personaText(ctx.persona ?? null), sample: ctx.sample ?? "" }), systems?.polish));
        const done = applyEdits(sections, cleanEdits(raw, new Set(lines.map((l) => l.id))), { names, allow });
        const tidied = tidy(done.sections);
        sections = tidied.sections;
        polish = { applied: done.applied.slice(0, 100), refused: done.refused.slice(0, 100) };
        st = { ...st, tidied: [...(st.tidied ?? []), ...tidied.notes].slice(-100) };
      }
      st = { ...st, sections, polish };
      await save({ styled: st });
    }
    const out = st.sections;
    const title = proofreadTitle(brief.h1, out, examples.length);
    const result = styleResult(start, out, st.findings ?? [], examples, claimLines, allow);
    await save({ styled: { ...st, sections: out, ...result, proofread: title.notes, ...(title.title ? { title: title.title } : {}), done: true }, step: "check" });
  }
  const urls = [...brief.research.sources.map((s) => s.url), ...brief.internalLinks.map((l) => l.url)];

  // The score round: the draft's score (draftScore.ts) and, from the judge, its information gain over the top pages.
  // Below either bar, the sections they name are revised once, each rewrite audited, before the fact check.
  if (d.styled && !samples && !d.styled.review?.done) {
    let st: Styled = d.styled;
    const scoreOf = (secs: Section[]) => scoreDraft(buildDoc(brief, secs, []).content as PmNode, brief, allow);
    let rv = st.review;
    if (!rv) {
      const sc = scoreOf(st.sections);
      let gain: Gain | null = null;
      if (deps.gain) {
        if (late()) return later;
        const raw = await orSkip(deps.gain(judge, gainPrompt(st.sections)));
        gain = raw === null ? null : cleanGain(raw, st.sections.map((x) => x.key));
      }
      const low = sc.score < SCORE_MIN || (gain !== null && gain.gain < GAIN_MIN);
      const asks = low && deps.styleFix ? [...reviseAsks(st.sections, sc, gain, (x) => countWords(sectionPlain(x))).entries()] : [];
      rv = { score: sc.score, fixes: sc.fixes, gain, asks, next: 0, revised: [], blocked: [] };
      st = { ...st, review: rv };
      await save({ styled: st });
    }
    const out = [...st.sections];
    for (let k = rv.next; k < rv.asks.length; k++) {
      const [si, list]: [number, string[]] = rv.asks[k];
      const sec: Section | undefined = out[si];
      if (sec && deps.styleFix) {
        if (over()) return later;
        const fixed = cleanSection(await orSkip(deps.styleFix(prefix, revisePrompt(sec, list))), planOf(sec));
        const audit = fixed.blocks.length ? reviseAudit(sec, fixed, { names, corpus, urls }) : { status: "BLOCK" as const, reasons: ["the rewrite came back empty"] };
        const lintOk = lintDraft([fixed], examples, allow).length <= lintDraft([sec], examples, allow).length;
        if (audit.status !== "BLOCK" && lintOk) {
          out[si] = fixed;
          rv = { ...rv, revised: [...rv.revised, sec.key] };
        } else rv = { ...rv, blocked: [...rv.blocked, { key: sec.key, why: audit.status === "BLOCK" ? audit.reasons.join("; ") : "the house lint finds more" }] };
      }
      rv = { ...rv, next: k + 1 };
      st = { ...st, sections: out, review: rv };
      await save({ styled: st });
    }
    st = { ...st, review: { ...rv, after: rv.revised.length ? scoreOf(out).score : rv.score, done: true } };
    await save({ styled: st });
  }
  const styled = d.styled!.sections;

  // Step 3: the fact check, one call by the judge over the whole draft, reading the pages at length. A line the
  // sources don't support is repaired from them when it can be, and cut when it can't. Then the lint runs again.
  if (!d.checked) {
    if (late()) return later;
    const raw = (await deps.check(judge, checkPrompt(styled, samples ? "" : systems?.claims))) as { cut?: unknown };
    const field = (c: unknown, k: string, n: number) => str((c as Record<string, unknown> | null)?.[k], n);
    const named = (Array.isArray(raw?.cut) ? raw.cut : []).map((c) => ({ id: field(c, "id", 40), why: field(c, "why", 300), fix: field(c, "fix", 1200) })).filter((c) => c.id);
    const checked = applyCheck(styled, named, { urls, domain: ctx.brand.domain }, { corpus, allow, style: !samples });
    checked.sections = trim(checked.sections);
    await save({ checked: { ...checked, lint: samples ? 0 : lintDraft(checked.sections, examples, allow).length }, check_at: new Date(now()).toISOString(), step: "images" });
  }
  const final = d.checked!.sections;

  // Step 4: images. The worker takes the screenshots and draws the rest; this waits for it without paying. With the
  // visual agent on, the step is skipped: the agent works on the saved doc (below).
  if (!d.images && (await visualAgent())) await save({ images: NO_IMAGES, step: "modules" });
  if (!d.images && deps.images) {
    const out = await deps.images({ draft: d, brief, sections: final, ctx, prefix });
    if (out.state === "wait") return { state: "wait", seconds: 15, why: out.why };
    await save({ images: { placed: out.placed, missing: out.missing, featured: out.featured }, step: "modules" });
  }

  // Step 3: modules, each built, checked, retried once, or dropped.
  const validate = deps.validate ?? validateModule;
  const mods = [...d.modules];
  for (let j = 0; j < brief.modules.length; j++) {
    const m = brief.modules[j];
    const state = mods[j];
    if (state && state.status !== "retry") continue;
    if (over()) return later;
    const section = final.find((s) => s.h2.toLowerCase() === m.placement.toLowerCase());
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
  if (d.styled && !d.styled.proof) await save({ styled: { ...d.styled, proof: proofDraft(final, { examples, allow, style: !samples }), score: scoreDraft(buildDoc(brief, final, []).content as PmNode, brief, allow, { style: !samples }).score } });

  // Step 4: into the doc. Free, and safe to repeat.
  const built = brief.modules.map((module, j) => ({ module, html: mods[j]?.status === "ok" ? mods[j]!.html! : "", text: mods[j]?.text })).filter((m) => m.html);
  // A template that couldn't be built stays as a note where it goes, so a person can add it.
  const dropped = brief.notes ? brief.modules.flatMap((module, j) => (mods[j]?.status === "dropped" && isTemplate(module.type) ? [{ module, error: mods[j]!.error ?? "" }] : [])) : [];
  const doc = buildDoc(brief, final, built, d.images ?? null, d.styled?.title ?? null, dropped);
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
      if (have.status === "ready" && !ask.confirm && (await store.editedByHand(have))) return { ok: false, status: 409, error: "This draft was edited by hand. Regenerating replaces those edits.", edited: true };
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
 * draft is left alone, so an outline written again never replaces someone's draft. A draft the plan has no room for
 * leaves the outline approved with the reason, and Write draft tries again.
 */
export async function chainDraft(store: ChainStore, quota: QuotaStore, briefId: string, plan: { limit: number; period: string; scope?: "brand" | "workspace"; tasks?: number }): Promise<ChainOut> {
  const b = await store.brief(briefId);
  if (!b) return { state: "skipped", why: "gone" };
  if (b.status !== "ready" || !b.brief) return { state: "skipped", why: b.status };
  if (await quota.draftFor(b.item_id)) return { state: "skipped", why: "has a draft" };
  if (!(await store.approve(b.id))) return { state: "skipped", why: "moved" };
  const out = await requestDraft(quota, { brief: { ...b, status: "approved" }, limit: plan.limit, period: plan.period, scope: plan.scope, tasks: plan.tasks, userId: b.created_by ?? null });
  if (!out.ok) {
    await store.note(b.id, out.error);
    return { state: "stopped", error: out.error };
  }
  if (out.started) await store.queue(out.draftId, out.version);
  return { state: "started", draftId: out.draftId };
}
