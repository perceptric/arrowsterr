// How many links an article keeps. A page reads best with a few links that matter: the source of a statistic or a
// quote, the brand's own pages, and each featured tool's own site. The prompts ask for that and this makes sure of it,
// since every later pass keeps the links it finds. Only links go; the words stay. Pure.
import type { Block, Section } from "./writerDraft.ts";

const WORDS_PER_SOURCE = 400;
const MIN_SOURCES = 3;
const MAX_SOURCES = 6;
/** Every link counted, the brand's and the featured tools' too, for the draft score. */
const WORDS_PER_LINK = 150;
const FEW_LINKS = 8;
/** An anchor longer than this shrinks to its number. */
const MAX_ANCHOR_WORDS = 5;

/** The sources an article of this length links to, at most. */
export const sourceLinkCap = (words: number) => Math.min(MAX_SOURCES, Math.max(MIN_SOURCES, Math.round(words / WORDS_PER_SOURCE)));
/** All the links an article of this length can carry before it reads as heavy. */
export const maxLinks = (words: number) => Math.max(FEW_LINKS, Math.round(words / WORDS_PER_LINK));

export const linkKey = (u: string) => u.replace(/#.*$/, "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase();
export const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
};
/** Whether a link goes to the brand's own site. */
export const onSite = (url: string, domain: string) => {
  const [host, own] = [hostOf(url), domain.replace(/^www\./, "").toLowerCase()];
  return Boolean(own) && (host === own || host.endsWith(`.${own}`));
};

const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g;
const wordCount = (t: string) => t.replace(LINK, "$1").split(/\s+/).filter(Boolean).length;
// Money, a percent, or a number of three digits and more: matches "$14", "35%", "1,200"; rejects "3 steps". https://regex101.com/?regex=%5B%24%E2%82%AC%C2%A3%5D%5Cs%3F%5Cd%7C%5Cd%5Cs%3F%28%3F%3A%25%7Cpercent%5Cb%29%7C%5Cd%7B3%7D&testString=35%25
const STAT = /[$€£]\s?\d|\d\s?(?:%|percent\b)|\d{3}/;
const YEAR = /\b(?:19|20)\d\d\b/g;
// Someone's own words, three or more: matches “we doubled our bookings”; rejects "review reply". https://regex101.com/?regex=%5B%22%E2%80%9C%5D%5B%5E%22%E2%80%9D%5D%2B%5Cs%5B%5E%22%E2%80%9D%5D%2B%5Cs%5B%5E%22%E2%80%9D%5D%2B%5B%22%E2%80%9D%5D&testString=%22we%20doubled%20bookings%22
const QUOTE = /["“][^"”\s]+\s[^"”\s]+\s[^"”]+["”]/;
/** How much a line wants its source: a statistic or a quote most, then any other number, then the rest. */
const PLAIN = 2 as const;
function rankOf(line: string): 0 | 1 | typeof PLAIN {
  if (STAT.test(line.replace(YEAR, "")) || QUOTE.test(line)) return 0;
  return /\d/.test(line) ? 1 : PLAIN;
}
// A number with up to two words after it: matches "$1,200 a month", "35% of guests". https://regex101.com/?regex=%5B%24%E2%82%AC%C2%A3%5D%3F%5Cd%5B%5Cd%2C.%5D*%25%3F%28%3F%3A%5Cs%5B%5Cw%27-%5D%2B%29%7B0%2C2%7D&testString=%241%2C200%20a%20month%20on
const NUMBER = /[$€£]?\d[\d,.]*%?(?:\s[\w'-]+){0,2}/;

/** A number's words end on one that means something: "10 years is" is "10 years". */
const LOOSE_END = /\s(?:a|an|and|are|at|by|for|in|is|of|on|or|that|the|to|was|with)$/i;

/** The sentence around a link, without its other links' addresses. */
function lineAt(text: string, from: number, to: number): string {
  const start = Math.max(0, ...[...text.slice(0, from).matchAll(/[.!?]\s/g)].map((m) => m.index + 1));
  const end = text.slice(to).search(/[.!?](?:\s|$)/);
  return text.slice(start, end < 0 ? undefined : to + end).replace(LINK, "$1");
}

/** A link on few words: a long anchor with a number in it links the number alone. */
function shorten(anchor: string, url: string): string {
  const number = wordCount(anchor) > MAX_ANCHOR_WORDS ? NUMBER.exec(anchor) : null;
  if (!number) return `[${anchor}](${url})`;
  const words = number[0].replace(LOOSE_END, "");
  return `${anchor.slice(0, number.index)}[${words}](${url})${anchor.slice(number.index + words.length)}`;
}

/**
 * The sections with the links that earn their place: each of the brand's own pages once, each featured tool's page
 * once, and for sources one a section and one a site. The lines that need a source most get the links, up to the cap;
 * a line with no number only gets one while the article has fewer than MIN_SOURCES. With `sources`, a link to any
 * other page goes too, so it never takes a real source's place.
 */
export function trimLinks(sections: Section[], opts: { domain: string; examples?: { url: string }[]; sources?: string[] }): { sections: Section[]; dropped: number } {
  const texts = (b: Block) => [b.text, ...b.items, ...b.rows.flat()];
  const cap = sourceLinkCap(sections.flatMap((s) => s.blocks).reduce((n, b) => n + wordCount(texts(b).join(" ")), 0));
  const featured = new Set((opts.examples ?? []).map((e) => linkKey(e.url)));
  const saved = opts.sources ? new Set(opts.sources.map(linkKey)) : null;

  // Every link in reading order, by its number: the ones to keep are picked first, then the text is written.
  const keep = new Set<number>();
  const pages = new Set<string>();
  const found: { n: number; section: number; site: string; rank: number }[] = [];
  let count = 0;
  sections.forEach((s, section) =>
    s.blocks.flatMap(texts).forEach((text) => {
      for (const m of text.matchAll(LINK)) {
        const [n, url] = [count++, m[2]];
        const page = linkKey(url);
        if (onSite(url, opts.domain) || featured.has(page)) {
          if (!pages.has(page)) keep.add(n);
          pages.add(page);
        } else if (!saved || saved.has(page)) {
          const rank = rankOf(lineAt(text, m.index, m.index + m[0].length));
          // A whole clause in blue on a line with no number reads as a wall, so it isn't worth keeping.
          if (rank !== PLAIN || wordCount(m[1]) <= MAX_ANCHOR_WORDS) found.push({ n, section, site: hostOf(url), rank });
        }
      }
    }),
  );
  const picked: typeof found = [];
  for (const l of [...found].sort((a, b) => a.rank - b.rank || a.n - b.n))
    if (picked.length < (l.rank === PLAIN ? MIN_SOURCES : cap) && !picked.some((p) => p.section === l.section || p.site === l.site)) picked.push(l);
  const sourced = new Set(picked.map((l) => l.n));

  let at = 0;
  const trim = (text: string) =>
    text.replace(LINK, (all, anchor: string, url: string) => {
      const n = at++;
      if (sourced.has(n)) return shorten(anchor, url);
      return keep.has(n) ? all : anchor;
    });
  const out = sections.map((s) => ({ ...s, blocks: s.blocks.map((b): Block => ({ ...b, text: trim(b.text), items: b.items.map(trim), rows: b.rows.map((r) => r.map(trim)) })) }));
  return { sections: out, dropped: count - keep.size - sourced.size };
}
