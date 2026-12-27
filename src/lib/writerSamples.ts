// How the writer writes: from sample articles (styleSamples.ts), the brand's own or the default ones. It plans
// lightly, then writes the whole article in one go with every sample in view, the way a person reads a few articles
// they like and sits down to write.
// There are no writing rules and no editing passes. What stays is about truth: the fact check (writerDraft.ts) and a
// check that no sentence was lifted from a sample. Pure: the paid calls live in writerServer.ts.
import { claimLines, sectionPlain, type Block, type Section } from "./writerDraft.ts";
import { barText, type BriefRow, type SourcePage, type WriterBrief, type WriterContext } from "./writerBrief.ts";
import { searchesText, type SearchGroup } from "./searchGroups.ts";
import { isListicle } from "./listicle.ts";
import { LANDING_PLAN, LANDING_WRITE, landingText } from "./landingPages.ts";
import { TEMPLATE_KINDS } from "./interactiveTemplates.ts";
import { kindsForPrompt } from "./moduleCatalog.ts";
import { TITLE_MAX } from "./planTitles.ts";
import { backedBy } from "./factAudit.ts";
import { copiedLines, type StyleSample } from "./styleSamples.ts";
import type { Loose } from "./writerFormat.ts";

/** The longest article written in one go: it has to fit one reply, inside one turn of the worker. */
export const MAX_ONE_GO = 6000;
const LINKS_SHOWN = 150;

/** The light plan: what to cover and what's true. How it reads is left to the samples. */
export function samplesBriefPrompt(b: Pick<BriefRow, "keyword" | "notes" | "note">, c: WriterContext, factNotes: string | undefined, groups: SearchGroup[], sources: SourcePage[]): string {
  const searches = searchesText(groups);
  const bar = barText(sources);
  const links = c.sitemap.slice(0, LINKS_SHOWN);
  const options = !c.landing && isListicle(b.keyword, c.stage);
  return `${factNotes ? `${factNotes}\n\n` : ""}${c.landing ? `${landingText(b.keyword)}\n\n` : ""}Plan ${c.landing ? "a landing page" : "an article"} on "${b.keyword}" for ${c.brand.name}. The plan says what the article covers and which facts it can use. The writer reads the sample articles above and decides how it reads, so keep points to short notes, never finished sentences to copy.
${b.notes ? `\nThe editor's notes:\n${b.notes}\n` : ""}${b.note ? `\nThe editor asked for this change: ${b.note}\n` : ""}
${links.length ? `The brand's own pages (internal links must come from this list):\n${links.join("\n")}\n` : "The brand's sitemap is not known: leave internalLinks empty.\n"}
${searches ? `${searches}\n` : ""}${bar ? `${bar}\n` : ""}
${c.landing ? `${LANDING_PLAN}\n\n` : ""}Fill in:
- titles, h1: 5 titles and the best one, under ${TITLE_MAX} characters, titled the way the sample articles are, with "${b.keyword}" in them.
- metaDescription (under 155 characters), slug, searchIntent, reader, angle, wordTarget (up to ${MAX_ONE_GO}).
- outline: the H2s in order, titled the way the sample articles title theirs, with the points to cover under each. Cover what most of the top pages cover and what people search, and leave out padding. searches: the searches above that the section answers.${options ? ` The reader wants options to choose from, so each option the sources name well gets an H2 with its name in it.` : ""}
- entities, gaps, checks: names to mention, what the top pages miss, and facts the sources don't confirm.
- faqs: questions from People Also Ask the article doesn't answer elsewhere, or none.
- internalLinks: up to 4 pages that help this reader, each with an anchor and the H2 it goes under.
- cta: what the reader can do next with ${c.brand.name}, and where it goes.
- examples: each tool, company or page the article features, in order, with its name as the H2 has it, its own address, its facts and sources. opener: leave it empty.
- images: a screenshot (with its url) or a drawn image where one helps. placement is the exact H2, or "intro".
- modules: usually none. One only where the reader works out a number or picks an option:
${kindsForPrompt(TEMPLATE_KINDS)
  .split("\n")
  .map((l) => `  - ${l}`)
  .join("\n")}
- job, pov: what the reader can do after reading, and what the article argues. leadingWord: leave it empty. shape: how the article is built, in picked; leave the rest empty.
- intro and each outline part: job, points, and facts (ids of the fact notes it stands on). Any number, price, date or claim about a named product comes from a fact note.
- topPages, aiAnswers: what Google's top pages and the AI answers say, in a few sentences.
- Never invent a fact.`;
}

/** The plan, as the writer reads it before writing. */
export function planText(b: WriterBrief, notes: string): string {
  const options = (b.examples ?? []).map((e) => `### ${e.name} (${e.url})\n${e.facts.map((f) => `- ${f}`).join("\n")}${e.page?.text ? `\nFrom its own site:\n${e.page.text}` : ""}`);
  return [
    `Title: ${b.h1}`,
    `Reader: ${b.reader}`,
    `What they came for: ${b.searchIntent}`,
    `Angle: ${b.angle}`,
    b.pov ? `What the article argues: ${b.pov}` : "",
    `Length: around ${Math.min(b.wordTarget, MAX_ONE_GO)} words`,
    `What to cover:\n${b.outline.map((p) => `## ${p.h2}\n${[...p.points, ...p.h3.map((h) => [h.title, ...h.points].join(": "))].map((x) => `- ${x}`).join("\n")}`).join("\n")}`,
    b.faqs.length ? `Questions to answer at the end, under "## Frequently asked questions" with each as an H3:\n${b.faqs.map((f) => `- ${f.question} (${f.answer})`).join("\n")}` : "",
    b.entities.length ? `Worth naming: ${b.entities.join(", ")}` : "",
    b.gaps.length ? `What other pages miss:\n${b.gaps.map((g) => `- ${g}`).join("\n")}` : "",
    options.length ? `What it features:\n\n${options.join("\n\n")}` : "",
    b.internalLinks.length ? `Pages to link to:\n${b.internalLinks.map((l) => `- [${l.anchor}](${l.url}), under "${l.where}"`).join("\n")}` : "",
    b.cta.text ? `What the reader can do next, said ${b.faqs.length ? "before the questions" : "at the end"}: ${b.cta.text}` : "",
    b.modules.length ? `Built separately, so don't write them: ${b.modules.map((m) => `${m.title}, after "${m.placement}"`).join("; ")}` : "",
    b.checks?.length ? `Not confirmed, so don't state these:\n${b.checks.map((x) => `- ${x}`).join("\n")}` : "",
    notes ? `The editor's notes:\n${notes}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The one call that writes the article. */
export const articlePrompt = (b: WriterBrief, brand: string, notes: string, note: string | null) => `The plan:

${planText(b, notes)}
${note ? `\nThe editor asked for this change to the last version: ${note}\n` : ""}
${b.landing ? LANDING_WRITE(brand) : `Now write the whole article for ${brand}, the way the sample articles are written.`}

Every number, price, date, quote and claim about a named product comes from the facts above. When they don't say, leave it out. Never write that the team tested or used something unless the facts say so. Link a source where you use its number or quote.

Reply with the article in Markdown: start with the opening, without the title, and keep the plan's H2s as they're worded, since images are placed by them. Use Markdown's own lists, tables, quotes and bold where the article has them, and end on the last ${b.faqs.length ? "answer" : "section"}.`;

/** One section written again on its own, for the review screen. */
export const sectionAgainPrompt = (b: WriterBrief, h2: string, points: string[], notes: string, note: string | null) => `The plan:

${planText(b, notes)}

Write only ${h2 ? `the section "${h2}"` : "the opening, before the first H2"}, the way the sample articles are written.${points.length ? `\nCover:\n${points.map((p) => `- ${p}`).join("\n")}` : ""}
${note ? `\n${note}\n` : ""}
Every number, price, date, quote and claim about a named product comes from the facts above. When they don't say, leave it out.

Reply with the section in Markdown, without its H2.`;

// ─────────────── Markdown to sections ───────────────
const FAQ_H2 = /^(frequently asked questions|faqs?)\b/i;
const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/;
const BULLET = /^\s*[-*+]\s+(.+)$/;
const NUMBER = /^\s*\d{1,3}[.)]\s+(.+)$/;
const ROW = /^\s*\|(.+)\|\s*$/;
// The line under a table's header: matches "| --- | :-: |", rejects "| Price | $9 |".
const RULE_ROW = /^\s*\|?[\s:|-]*-{2,}[\s:|-]*\|?\s*$/;
const key = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const block = (type: Block["type"], x: Partial<Block> = {}): Block => ({ type, text: "", items: [], rows: [], ...x });
const cells = (line: string) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));

/** Markdown blocks as the draft's: paragraphs, H3s, lists, quotes and tables. Text in a code fence, such as an email to
 * copy, is a quote with a paragraph for each line. */
export function markdownBlocks(md: string): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push(block("p", { text: para.join(" ") }));
    para = [];
  };
  let fence = false;
  let quoting = false;
  for (const line of md.replace(/\r/g, "").split("\n")) {
    const t = line.trim();
    if (/^(```|~~~)/.test(t)) {
      flush();
      fence = !fence;
      continue;
    }
    if (fence) {
      if (t) out.push(block("quote", { text: t }));
      continue;
    }
    const inQuote = quoting;
    quoting = /^>\s?\S/.test(t);
    const last = out.at(-1);
    const head = t.match(HEADING);
    const item = line.match(BULLET) ?? line.match(NUMBER);
    if (!t || /^([-*_])\1{2,}$/.test(t.replace(/\s/g, ""))) flush();
    else if (head) {
      flush();
      out.push(block("h3", { text: head[2].replace(/\*\*/g, "") }));
    } else if (item) {
      const type = BULLET.test(line) ? "ul" : "ol";
      const open = !para.length;
      flush();
      const n = Number(line.match(/^\s*(\d+)/)?.[1] ?? 1);
      if (open && last?.type === type) last.items.push(item[1]);
      else out.push(block(type, { items: [item[1]], ...(type === "ol" && n > 1 ? { start: n } : {}) }));
    } else if (ROW.test(line)) {
      flush();
      if (RULE_ROW.test(line)) continue;
      if (last?.type === "table" && last === out.at(-1)) last.rows.push(cells(line));
      else out.push(block("table", { rows: [cells(line)] }));
    } else if (t.startsWith(">")) {
      flush();
      const text = t.replace(/^>\s?/, "");
      if (inQuote && text && last?.type === "quote") last.text = `${last.text} ${text}`.trim();
      else if (text) out.push(block("quote", { text }));
    } else if (!para.length && /^\s{2,}/.test(line) && (last?.type === "ul" || last?.type === "ol")) last.items[last.items.length - 1] += ` ${t}`;
    else para.push(t);
  }
  flush();
  return out;
}

/**
 * The article as the draft's sections: the opening, one for each H2, and the FAQ. An H2 the writer reworded takes the
 * plan's place and keeps the plan's key, so its images, module and links still find it.
 */
export function articleSections(md: string, b: Pick<WriterBrief, "outline" | "h1">): Section[] {
  // A fence around the whole reply, and the title when it was written after all.
  const text = md.trim().replace(/^```(?:markdown|md)?\n([\s\S]*?)\n```$/i, "$1").replace(/^#\s+.+\n+/, "");
  const parts: { h2: string; body: string[] }[] = [{ h2: "", body: [] }];
  for (const line of text.split("\n")) {
    const h = line.match(/^##\s+(.+?)\s*#*$/);
    if (h) parts.push({ h2: h[1].replace(/\*\*/g, "").trim(), body: [] });
    else parts.at(-1)!.body.push(line);
  }
  const plan = b.outline.map((o) => key(o.h2));
  const used = new Set<number>();
  const written = parts.slice(1).filter((p) => !FAQ_H2.test(p.h2));
  const at = written.map((p) => {
    const i = plan.findIndex((k, n) => !used.has(n) && k === key(p.h2));
    if (i >= 0) used.add(i);
    return i;
  });
  let extra = b.outline.length;
  const sections = written.map((p, n): Section => {
    let i = at[n];
    let h2 = p.h2;
    // Same number of H2s and this one's place in the plan is free: it's that section, reworded.
    if (i < 0 && written.length === plan.length && !used.has(n)) {
      used.add((i = n));
      h2 = b.outline[n].h2;
    } else if (i >= 0) h2 = b.outline[i].h2;
    return { key: `h2-${i >= 0 ? i : extra++}`, h2, blocks: markdownBlocks(p.body.join("\n")) };
  });
  const faq = parts.slice(1).filter((p) => FAQ_H2.test(p.h2));
  return [
    { key: "intro", h2: "", blocks: markdownBlocks(parts[0].body.join("\n")) },
    ...sections,
    ...faq.slice(0, 1).map((p): Section => ({ key: "faq", h2: "Frequently asked questions", blocks: markdownBlocks(p.body.join("\n")) })),
  ].filter((s) => s.blocks.length);
}

// ─────────────── the copy check ───────────────
const S = { type: "string" } as const;
export const REWORD_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["lines"],
  properties: { lines: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "text"], properties: { id: S, text: S } } } },
};

/** Lines lifted from a sample, by the claim ids the fact check uses. */
export const copied = (sections: Section[], samples: StyleSample[]) => copiedLines(claimLines(sections), samples);

export function rewordPrompt(sections: Section[], hits: { id: string }[]): string {
  const ids = new Set(hits.map((h) => h.id));
  return `These lines of the article repeat a sample article nearly word for word. Say the same thing in new words, the way the rest of the article talks. Change no fact, number, name or link.

${claimLines(sections)
  .filter((l) => ids.has(l.id))
  .map((l) => `${l.id}: ${l.text}`)
  .join("\n")}

The article, for how it talks:
${sections.map(sectionPlain).join("\n\n").slice(0, 8000)}

Reply with lines: [{id, text}], one for each line above.`;
}

/** What the reword call returned, as repairs for applyCheck: a line with no new wording is cut there. */
export function rewordFixes(raw: unknown, hits: { id: string; title: string }[]): { id: string; why: string; fix: string }[] {
  const list = (raw as { lines?: unknown } | null)?.lines;
  const byId = new Map((Array.isArray(list) ? list : []).map((l) => [String((l as { id?: unknown })?.id ?? ""), String((l as { text?: unknown })?.text ?? "").trim()]));
  return hits.map((h) => ({ id: h.id, why: `Repeats "${h.title}"`, fix: byId.get(h.id) ?? "" }));
}

// ─────────────── the lines around a cut ───────────────
/** The fact check took lines out, and these no longer read right without them (writerFormat.ts looseLines). */
export function mendPrompt(sections: Section[], loose: Loose[]): string {
  const text = new Map(claimLines(sections).map((l) => [l.id, l.text]));
  const touched = new Set(loose.map((l) => Number(l.id.split(".")[0])));
  return `The fact check took some lines out of this article, and these lines no longer read right where they stand. Give each one new words so it does, the way the rest of the article talks. Add no fact, number or name that isn't already in its section, and keep its links. A line that's fine as it is comes back the same.

${loose.map((l) => `${l.id}: ${text.get(l.id) ?? ""}\n(${l.why})`).join("\n\n")}

Where they stand:
${sections
  .filter((_, i) => touched.has(i))
  .map(sectionMarkdown)
  .join("\n\n")}

Reply with lines: [{id, text}], one for each line above.`;
}

/** A section as the model reads it, with its lists and headings in place. */
const sectionMarkdown = (s: Section) =>
  [s.h2 ? `## ${s.h2}` : "", ...s.blocks.map((b) => (b.type === "h3" ? `### ${b.text}` : b.items.length ? b.items.map((i) => `- ${i}`).join("\n") : b.rows.length ? b.rows.map((r) => r.join(" | ")).join("\n") : b.text))].filter(Boolean).join("\n\n");

/** What the mend call returned, as repairs for applyCheck. New words that bring a value the sources don't have are
 * dropped; a line that can't stay as it was is then cut, and any other stays. */
export function mendFixes(raw: unknown, loose: Loose[], sections: Section[], known: string): { id: string; why: string; fix: string }[] {
  const list = (raw as { lines?: unknown } | null)?.lines;
  const said = new Map((Array.isArray(list) ? list : []).map((l) => [String((l as { id?: unknown })?.id ?? ""), String((l as { text?: unknown })?.text ?? "").trim()]));
  const was = new Map(claimLines(sections).map((l) => [l.id, l.text]));
  const backed = backedBy(known);
  return loose.flatMap((l) => {
    const fix = said.get(l.id) ?? "";
    if (fix && fix === was.get(l.id)) return [];
    if (fix && backed(fix)) return [{ id: l.id, why: l.why, fix }];
    return l.must ? [{ id: l.id, why: l.why, fix: "" }] : [];
  });
}
