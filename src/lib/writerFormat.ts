// How a finished article is laid out: lists that keep the line leading into them, links that show once, an FAQ that
// repeats nothing. The fact check takes lines out of an article after it's written, and these fixes close the gaps it
// leaves. None of it says how to write (that comes from the samples, styleSamples.ts). Pure.
import { splitSentences } from "./sentences.ts";
import { linkKey, onSite } from "./linkBudget.ts";
import { claimLines, inlinePlain, type Block, type Section } from "./writerDraft.ts";

/** A line that no longer reads right where it stands. must: it can't stay as it is, so it goes when no new wording fits. */
export type Loose = { id: string; why: string; must: boolean };

const isList = (b: Block | undefined) => b?.type === "ul" || b?.type === "ol";
const same = (t: string) => inlinePlain(t).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Ends in a colon, so something has to follow it: matches "Here are the parts:" and "**Try these:**". */
export const leadsIn = (t: string) => inlinePlain(t).endsWith(":");
/** A block that a line ending in a colon can lead into. */
const follows = (b: Block | undefined) => Boolean(b) && b!.type !== "h3";

/** A paragraph without its last sentence, or null when that was all of it. */
function withoutLast(b: Block): Block | null {
  const kept = splitSentences(b.text).slice(0, -1);
  return kept.length ? { ...b, text: kept.join(" ") } : null;
}

// ─────────────── counts ───────────────
const NUMBER_WORDS: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
// "Follow these 3 steps to plan the month:" counts the list after it. A sentence that names another list noun after
// its count ("a shortlist of seven tools, ... use it in these ways:") is counting something else.
const COUNTED = new RegExp(`\\b(\\d{1,2}|${Object.keys(NUMBER_WORDS).join("|")})\\s+(?:\\w+\\s+)?(steps?|ways?|tips?|things|reasons?|questions?|mistakes?|signs?|types?|rules?|options?|tools?|checks?|parts?|stages?|habits?|ideas?|examples?)\\b([^.!?:]{0,100}):\\s*$`, "i");
const OTHER_LIST = /\b(?:these|the following)\s+([a-z]+s)\b/i;

/** What a paragraph's last sentence says the list after it holds, when the list holds another number: "five parts". */
export function miscount(p: Block, list: Block | undefined): string | null {
  if (p.type !== "p" || !list || !isList(list)) return null;
  const m = inlinePlain(splitSentences(p.text).at(-1) ?? "").match(COUNTED);
  if (!m) return null;
  const noun = m[2].toLowerCase().replace(/s$/, "");
  const other = m[3].match(OTHER_LIST)?.[1]?.toLowerCase().replace(/s$/, "");
  if (other && other !== noun) return null;
  const n = Number(m[1]) || NUMBER_WORDS[m[1].toLowerCase()];
  return n && n !== list.items.length ? `${m[1]} ${m[2]}` : null;
}

/** An opened quotation mark that never closes. An inch mark (27") doesn't count. */
export const openQuote = (t: string) => (t.replace(/\d"/g, "").split('"').length - 1) % 2 === 1 || t.split("“").length !== t.split("”").length;

// ─────────────── after the fact check ───────────────
/** The lines ending in a colon that the check wants cut while the list under them stays: they need new words instead. */
export function leadsKept(sections: Section[], cut: Set<string>): Set<string> {
  const out = new Set<string>();
  sections.forEach((s, si) =>
    s.blocks.forEach((b, bi) => {
      const list = s.blocks[bi + 1];
      const lines = b.type === "p" ? splitSentences(b.text) : [];
      const id = `${si}.${bi}.${lines.length - 1}`;
      if (isList(list) && cut.has(id) && leadsIn(lines.at(-1)!) && list.items.some((_, k) => !cut.has(`${si}.${bi + 1}.i${k}`))) out.add(id);
    }),
  );
  return out;
}

/**
 * What the check broke, by the ids of the sections after it: a line whose lead-in was cut, a count that no longer
 * matches its list, a quotation mark left open, and the lead-ins kept for new words.
 */
export function looseLines(before: Section[], cut: Set<string>, after: Section[], leads: Set<string>): Loose[] {
  const was = claimLines(before);
  const text = new Map(was.map((l) => [l.id, l.text]));
  const leadText = new Set([...leads].map((id) => text.get(id)));
  // The sentence right after a cut one, in the same paragraph: it may start with "That" or "It", about a line that's gone.
  const orphan = new Set(
    was.filter((l) => {
      const [s, b, k] = l.id.split(".");
      return !cut.has(l.id) && Number(k) > 0 && cut.has(`${s}.${b}.${Number(k) - 1}`);
    }).map((l) => l.text),
  );
  const out = new Map<string, Loose>();
  const add = (l: Loose) => out.set(l.id, out.get(l.id) ?? l);
  after.forEach((s, si) =>
    s.blocks.forEach((b, bi) => {
      if (b.type !== "p" && b.type !== "quote") return;
      const lines = splitSentences(b.text);
      const answer = s.key === "faq" && s.blocks[bi - 1]?.type === "h3";
      lines.forEach((t, k) => {
        const id = `${si}.${bi}.${k}`;
        if (leadText.has(t)) add({ id, why: "The sources don't back this line. Say plainly what the list under it holds.", must: true });
        else if (orphan.has(t)) add({ id, why: answer && k === 0 ? "The start of this answer was cut. Answer the question in this line." : "The line before this one was cut. Make it stand without it.", must: answer && k === 0 });
      });
      const off = miscount(b, s.blocks[bi + 1]);
      if (off) add({ id: `${si}.${bi}.${lines.length - 1}`, why: `It says "${off}" and the list under it has ${s.blocks[bi + 1].items.length}.`, must: false });
      if (openQuote(b.text)) add({ id: `${si}.${bi}.${lines.findLastIndex(openQuote)}`, why: "A quotation mark is opened and never closed.", must: false });
    }),
  );
  return [...out.values()].filter((l) => !l.id.endsWith(".-1"));
}

// ─────────────── the layout ───────────────
/** The first link to a page stays; the same page linked again is plain words. */
function linkOnce(sections: Section[]): Section[] {
  const seen = new Set<string>();
  const once = (t: string) =>
    t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (all, words: string, url: string) => {
      const page = linkKey(url);
      if (seen.has(page)) return words;
      seen.add(page);
      return all;
    });
  return sections.map((s) => ({ ...s, blocks: s.blocks.map((b) => ({ ...b, text: once(b.text), items: b.items.map(once), rows: b.rows.map((r) => r.map(once)) })) }));
}

function layBlocks(blocks: Block[]): Block[] {
  const filled = blocks.filter((b) => b.text.trim() || b.items.length || b.rows.length > 1);
  // Numbered steps with text between them are one-item lists that count on: those stay.
  const counting = filled.some((b) => b.type === "ol" && (b.start ?? 1) > 1);
  return filled
    .map((b): Block => (b.items.length === 1 && (b.type === "ul" || !counting) ? { type: "p", text: b.items[0], items: [], rows: [] } : b))
    .flatMap((b, i, all) => (b.type === "p" && leadsIn(b.text) && !follows(all[i + 1]) ? (withoutLast(b) ?? []) : b))
    .filter((b, i, all) => b.type !== "h3" || follows(all[i + 1]));
}

/** The FAQ without the questions the article already has as headings, and without a closing line stuck under its last answer. */
function layFaq(sections: Section[], domain: string): Section[] {
  const at = sections.findIndex((s) => s.key === "faq");
  if (at < 0) return sections;
  const heads = new Set(sections.filter((s) => s.key !== "faq").flatMap((s) => [s.h2, ...s.blocks.filter((b) => b.type === "h3").map((b) => b.text)]).map(same));
  const asked: Block[][] = [];
  for (const b of sections[at].blocks) {
    if (b.type === "h3" || !asked.length) asked.push([b]);
    else asked.at(-1)!.push(b);
  }
  const kept = asked.filter((q, i) => q[0].type !== "h3" || (!heads.has(same(q[0].text)) && asked.findIndex((x) => same(x[0].text) === same(q[0].text)) === i));
  // A paragraph of its own after the last answer, with a link to the brand's site, closes the article.
  const last = kept.at(-1);
  const end = last && last.length > 2 && last.at(-1)!.type === "p" && [...last.at(-1)!.text.matchAll(/\]\(([^)\s]+)\)/g)].some((m) => onSite(m[1], domain)) ? last.pop()! : null;
  return sections
    .map((s, i) => (i === at ? { ...s, blocks: kept.flat() } : end && i === at - 1 ? { ...s, blocks: [...s.blocks, end] } : s))
    .filter((s) => s.key !== "faq" || s.blocks.length);
}

/** The article laid out: safe to run again on its own result. */
export const layOut = (sections: Section[], domain: string): Section[] =>
  linkOnce(layFaq(sections.map((s) => ({ ...s, blocks: layBlocks(s.blocks) })), domain)).filter((s) => s.key === "intro" || s.blocks.length);

// ─────────────── the title ───────────────
const TITLE_COUNT = /\b(\d{1,2})\s+(best|top|great|examples?|ways|tips|tools|ideas|types|steps|questions|mistakes|reasons|strategies|templates|alternatives|agencies|companies|apps|platforms|software)\b/i;

/** A title that counts its list ("9 Best CRMs"), with the number of numbered H2s the article ended up with. */
export function countedTitle(title: string, sections: Section[]): string {
  const m = title.match(TITLE_COUNT);
  const n = sections.filter((s) => /^\s*\d{1,2}[.)]\s/.test(s.h2)).length;
  return m && n ? title.replace(m[0], m[0].replace(m[1], String(n))) : title;
}
