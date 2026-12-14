// The bar a draft is measured against in the editor: how Google's top pages use each of the brief's terms, how long
// they run, and one content score that grades the draft and each top page the same way, so "Top 10 average" means
// the same thing as the draft's own number. Pure: page text in, numbers out. Shared by the server, the browser and tests.
import { coverage, relevance } from "./promptCoverage.ts";

/** How much a term matters: 3 when most top pages use it, 1 when few do. */
export type Importance = 1 | 2 | 3;
/** One of the brief's terms: how many top pages use it, how often they do (low to high), and how much it matters. */
export type TermRange = { term: string; pages: number; low: number; high: number; importance: Importance };
/** Each top page's content score, by its research source number. */
export type PageScore = { n: number; score: number };
export type DraftBar = {
  terms: TermRange[];
  /** The middle half of the top pages' lengths, rounded to 100 words. Null when no page has a length. */
  words: { low: number; high: number } | null;
  /** How many top pages the bar was read from. */
  pages: number;
  /** The top pages' average content score. */
  average: number | null;
  scores: PageScore[];
  /** The AI engines whose answers cited each source, by its number. Bars saved before this have none. */
  cites?: SourceCites[];
  at: string;
};
export type SourceCites = { n: number; engines: string[] };
export type BarAnswer = { engine: string; cited: string[] };
export type TermState = "missing" | "under" | "good" | "over";
export type BarPage = { n?: number; url: string; kind: string; position: number | null; words: number; body: string };

/** The top pages the bar reads: Google's results with text, best first. */
export const BAR_PAGES = 10;
/** A range is the middle half of the counts: from the 25th to the 75th percentile. */
const LOW_SHARE = 0.25;
const HIGH_SHARE = 0.75;
/** Share of top pages that use a term for it to count as high, then medium, importance. */
const HIGH_USE = 0.6;
const MEDIUM_USE = 0.3;
const HIGH: Importance = 3;
const MEDIUM: Importance = 2;
const LOW: Importance = 1;
const IMPORTANCE_BY_USE: { min: number; importance: Importance }[] = [
  { min: HIGH_USE, importance: HIGH },
  { min: MEDIUM_USE, importance: MEDIUM },
  { min: 0, importance: LOW },
];
/** A count counts as overused past the range's top by half the top, and never by less than this. */
const MIN_OVER_ROOM = 2;
const OVER_ROOM_SHARE = 0.5;
/** An overused term keeps this share of its credit. */
const OVER_CREDIT = 0.75;
const PERCENT = 100;
/** Lengths round to this many words. */
const WORD_STEP = 100;
/** A page with no rank sorts after every ranked page. */
const NO_RANK = 99;
/** A heading this close to a question asks the same thing. */
const SAME_QUESTION = 0.6;
/** Words this short keep their last "s": "gas", "bus". */
const SHORT_WORD = 3;
/** Words longer than this that end in "ies" fold to "y": "companies" → "company". */
const IES_WORD = 4;
const IES = "ies";

// Accent marks left after NFKD splits a letter: matches the mark in "é" → "e" + "́", rejects "e".
// https://regex101.com/?regex=%5B%5Cu0300-%5Cu036f%5D&testString=e%CC%81&flags=g
const ACCENTS = /[̀-ͯ]/g;
// Runs of anything that is not a letter or a digit: matches " - " in "a - b", rejects "ab".
// https://regex101.com/?regex=%5B%5E%5Cp%7BL%7D%5Cp%7BN%7D%5D%2B&testString=a%20-%20b&flags=gu
const NOT_WORD = /[^\p{L}\p{N}]+/gu;
// A character with a meaning in a pattern: matches "." in "v2.0", rejects "v".
// https://regex101.com/?regex=%5B.*%2B%3F%5E%24%7B%7D()%7C%5B%5C%5D%5C%5C%5D&testString=v2.0&flags=g
const SPECIAL = /[.*+?^${}()|[\]\\]/g;
// A word ending in "y" after a consonant, whose plural ends in "ies": matches "company", rejects "day".
// https://regex101.com/?regex=%5B%5Eaeiou%5Dy%24&testString=company
const CONSONANT_Y = /[^aeiou]y$/;
// A word ending in a single "s" (a plural to fold): matches "tools", rejects "glass".
// https://regex101.com/?regex=%5B%5Es%5Ds%24&testString=tools
const PLURAL_S = /[^s]s$/;
// The scheme and www at the start of an address: matches "https://www." in "https://www.a.com", rejects "a.com".
// https://regex101.com/?regex=%5Ehttps%3F%3A%5C%2F%5C%2F(www%5C.)%3F&testString=https%3A%2F%2Fwww.a.com
const SCHEME = /^https?:\/\/(www\.)?/;
// A query or hash and all after it: matches "?a=1#b" in "a.com/x?a=1#b", rejects "a.com/x".
// https://regex101.com/?regex=%5B%3F%23%5D.*%24&testString=a.com%2Fx%3Fa%3D1%23b
const QUERY = /[?#].*$/;
// Slashes at the end of an address: matches "//" in "a.com/x//", rejects "a.com/x".
// https://regex101.com/?regex=%5C%2F%2B%24&testString=a.com%2Fx%2F%2F
const TRAILING_SLASH = /\/+$/;

const fold = (s: string): string => s.toLowerCase().normalize("NFKD").replace(ACCENTS, "").replace(NOT_WORD, " ").trim();
const escape = (s: string): string => s.replace(SPECIAL, "\\$&");

/** One word of a term as a pattern that also takes its plural: "company" matches "companies", "tool" matches "tools". */
function wordPattern(w: string): string {
  if (w.endsWith(IES) && w.length > IES_WORD) return `${escape(w.slice(0, -IES.length))}(?:y|ies)`;
  if (CONSONANT_Y.test(w) && w.length > SHORT_WORD) return `${escape(w.slice(0, -1))}(?:y|ies)`;
  if (PLURAL_S.test(w) && w.length > SHORT_WORD) return `${escape(w.slice(0, -1))}(?:s|es)?`;
  return `${escape(w)}(?:s|es)?`;
}

/** A term as a pattern: its words in order, each with an optional plural, between word edges. */
function termPattern(term: string): RegExp | null {
  const words = fold(term).split(" ").filter(Boolean);
  // Built from the term: "crm tool" becomes a pattern that matches " crm tools " and rejects " crms tool ".
  // https://regex101.com/?regex=(%3F%3A%5E%7C%20)crm(%3F%3As%7Ces)%3F%20tool(%3F%3As%7Ces)%3F(%3F%3D%20%7C%24)&testString=best%20crm%20tools&flags=g
  return words.length ? new RegExp(`(?:^| )${words.map(wordPattern).join(" ")}(?= |$)`, "g") : null;
}

/** How many times a term appears in a text, plurals included. */
export function countTerm(text: string, term: string): number {
  const re = termPattern(term);
  return re ? (fold(text).match(re)?.length ?? 0) : 0;
}

/** The value at a share of a sorted list, read between its two nearest values. */
function percentile(sorted: number[], share: number): number {
  if (!sorted.length) return 0;
  const i = (sorted.length - 1) * share;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}

const byRank = (a: { position: number | null }, b: { position: number | null }): number => (a.position ?? NO_RANK) - (b.position ?? NO_RANK);

/** Google's top pages with text, in rank order. */
export function barPages<T extends BarPage>(pages: readonly T[], max = BAR_PAGES): T[] {
  return pages
    .filter((p) => p.kind === "serp" && p.body.trim())
    .sort(byRank)
    .slice(0, max);
}

const importanceOf = (share: number): Importance => IMPORTANCE_BY_USE.find((x) => share >= x.min)?.importance ?? LOW;

/** One term's range across the top pages: the middle half of the counts on pages that use it, at least once. */
function rangeOf(term: string, bodies: readonly string[]): TermRange {
  const used = bodies
    .map((b) => countTerm(b, term))
    .filter((c) => c > 0)
    .sort((a, b) => a - b);
  const low = Math.max(1, Math.round(percentile(used, LOW_SHARE)));
  const high = Math.max(low, Math.round(percentile(used, HIGH_SHARE)));
  return { term, pages: used.length, low, high, importance: importanceOf(bodies.length ? used.length / bodies.length : 0) };
}

/** Each term's range across the top pages, once per term. */
export function termRanges(terms: readonly string[], bodies: readonly string[]): TermRange[] {
  const named = terms.map((t) => t.trim()).filter((t) => fold(t));
  const once = named.filter((t, i) => named.findIndex((x) => fold(x) === fold(t)) === i);
  return once.map((t) => rangeOf(t, bodies));
}

/** Where a count sits against a term's range. */
export function termState(count: number, r: Pick<TermRange, "low" | "high">): TermState {
  if (!count) return "missing";
  if (count < r.low) return "under";
  const room = Math.max(MIN_OVER_ROOM, Math.ceil(r.high * OVER_ROOM_SHARE));
  return count > r.high + room ? "over" : "good";
}

/** One term's credit in a text: full at the low end of its range, part of it below, a little less when overused. */
function creditOf(text: string, r: TermRange): number {
  const n = countTerm(text, r.term);
  return termState(n, r) === "over" ? OVER_CREDIT : Math.min(1, n / r.low);
}

/**
 * The content score, 0 to 100: the share of the terms a text uses up to the low end of their range, each term
 * weighted by how many top pages use it.
 */
export function contentScore(text: string, ranges: readonly TermRange[]): number {
  const total = ranges.reduce((sum, r) => sum + r.importance, 0);
  if (!total) return 0;
  const got = ranges.reduce((sum, r) => sum + creditOf(text, r) * r.importance, 0);
  return Math.round((PERCENT * got) / total);
}

/** An address without its scheme, www, query, hash or trailing slash. */
const urlKey = (u: string): string => u.trim().toLowerCase().replace(SCHEME, "").replace(QUERY, "").replace(TRAILING_SLASH, "");

/** Whether two addresses are the same page, to match a link in the draft to a research source. */
export const sameSource = (a: string, b: string): boolean => Boolean(a.trim()) && urlKey(a) === urlKey(b);

const roundWords = (n: number): number => Math.max(WORD_STEP, Math.round(n / WORD_STEP) * WORD_STEP);

/** The middle half of the top pages' lengths. */
function wordRange(pages: readonly BarPage[]): DraftBar["words"] {
  const lengths = pages
    .map((p) => p.words)
    .filter((w) => w > 0)
    .sort((a, b) => a - b);
  if (!lengths.length) return null;
  const low = roundWords(percentile(lengths, LOW_SHARE));
  return { low, high: Math.max(low, roundWords(percentile(lengths, HIGH_SHARE))) };
}

/** For each source, the engines whose answers cited it. Sources no engine cited are left out. */
function citesOf(sources: readonly { n: number; url: string }[], answers: readonly BarAnswer[]): SourceCites[] {
  return sources
    .map((s) => ({ n: s.n, engines: [...new Set(answers.filter((a) => a.cited.some((u) => sameSource(u, s.url))).map((a) => a.engine))] }))
    .filter((c) => c.engines.length);
}

/**
 * The bar for a brief's terms, read from the research's pages. `sources` numbers the pages like the brief does, and
 * `answers` are the AI answers the research read, for which engines cite each source.
 */
export function barOf(terms: readonly string[], pages: readonly BarPage[], sources: readonly { n: number; url: string }[], answers: readonly BarAnswer[] = [], now = new Date()): DraftBar {
  const top = barPages(pages);
  const ranges = termRanges(
    terms,
    top.map((p) => p.body),
  );
  const graded = top.map((p) => ({ n: p.n ?? sources.find((s) => sameSource(s.url, p.url))?.n, score: contentScore(p.body, ranges) }));
  const scores = graded.flatMap((g) => (g.n ? [{ n: g.n, score: g.score }] : []));
  const average = graded.length && ranges.length ? Math.round(graded.reduce((sum, g) => sum + g.score, 0) / graded.length) : null;
  return { terms: ranges, words: wordRange(top), pages: top.length, average, scores, cites: citesOf(sources, answers), at: now.toISOString() };
}

/** A section of the draft: its heading and its text. */
export type DocSection = { heading: string; text: string };

/**
 * Whether a searcher's question is answered: a heading asks the same thing, or one section holds the question's main
 * words. Checked section by section, so words spread across the whole article don't count.
 */
export function answered(question: string, sections: readonly DocSection[]): boolean {
  return sections.some((s) => (Boolean(s.heading) && relevance(question, s.heading) >= SAME_QUESTION) || coverage(question, `${s.heading} ${s.text}`).state === "answered");
}
