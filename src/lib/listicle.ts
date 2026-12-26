// Bottom-of-funnel keywords win as listicles ("best SEO agencies"), so their slugs and briefs take that shape:
// the Content Plan's suggested slug, the brief's slug and its format. Pure, shared by the browser, server and tests.

const slugify = (s: string) => s.toLowerCase().replace(/^\/+/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Words that read wrong with an s: subjects and services named as a whole ("best seo for dentists").
const MASS = new Set(["seo", "geo", "aeo", "ppc", "sem", "smm", "crm", "erp", "marketing", "software", "advertising", "branding", "design", "development", "optimization", "content", "research", "management", "outreach", "pr", "copywriting", "hosting", "analytics", "automation", "support", "training", "consulting", "media", "data", "lead", "generation"]);
const SPLIT = /^(for|in|near|with|to|on|from|by|without|under|vs)$/;
const LEAD = /^(best|top|cheapest|leading)$/;

/** One noun made plural: agency to agencies, service to services, coach to coaches. Plural or mass words stay. */
export function plural(word: string): string {
  const w = word.toLowerCase();
  if (!w || MASS.has(w) || /\d/.test(w)) return word;
  if (/(ss|us|is)$/.test(w)) return /ss$/.test(w) ? `${word}es` : word;
  if (/s$/.test(w)) return word;
  if (/[^aeiou]y$/.test(w)) return `${word.slice(0, -1)}ies`;
  if (/(x|z|ch|sh)$/.test(w)) return `${word}es`;
  return `${word}s`;
}

/**
 * A listicle slug for a keyword: "seo agency" to "best-seo-agencies", "seo consultant for small business" to
 * "best-seo-consultants-for-small-business". The noun before "for", "in", "near" and the like (or the last word)
 * goes plural. A keyword that already leads with best or top, or compares ("vs", "alternatives"), keeps its words.
 */
export function listicleSlug(keyword: string): string {
  const words = keyword.toLowerCase().replace(/[^a-z0-9\s-]+/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return "";
  if (LEAD.test(words[0]) || words.includes("vs") || words.some((w) => /^alternatives?$/.test(w))) return slugify(words.join(" "));
  const cut = words.findIndex((w, i) => i > 0 && SPLIT.test(w));
  const head = cut > 0 ? cut - 1 : words.length - 1;
  const out = words.map((w, i) => (i === head ? plural(w) : w));
  return slugify(`best ${out.join(" ")}`);
}

export const isBofu = (stage: string | null | undefined) => stage === "bofu";

/** Keywords that ask for a ranked list of options, whatever their stage: "best crm", "freshdesk alternatives", "x vs y". */
const LIST_WORDS = /\b(best|top|alternatives?|vs\.?|versus|competitors|tools|software|apps|platforms)\b/i;
/** True when the article should be a listicle: a bottom-of-funnel piece, or a keyword that asks for options. */
export const isListicle = (keyword: string, stage: string | null | undefined) => isBofu(stage) || LIST_WORDS.test(keyword);

/** The most options one list page covers. */
export const MAX_OPTIONS = 25;
const NUMBERED = /^\s*\d{1,2}[.)]\s/;
const TITLE_COUNT = /\b(\d{1,2})\s+(?:best|top|great|leading|popular|alternatives|competitors|tools|apps|platforms|software|companies|agencies|options|services|solutions)\b/i;

/** How many options a ranking page lists: the number in its title ("15 Best ...") or its numbered headings, the larger. */
export function optionCount(p: { title: string | null; headings: string[] }): number {
  const inTitle = Number(p.title?.match(TITLE_COUNT)?.[1] ?? 0);
  const numbered = p.headings.filter((h) => NUMBERED.test(h)).length;
  return Math.max(inTitle, numbered);
}

/** The slug the Content Plan suggests: a listicle for bottom-of-funnel keywords, the keyword itself otherwise. */
export const planSlug = (keyword: string, stage: string | null | undefined) => (isBofu(stage) ? listicleSlug(keyword) : slugify(keyword));
