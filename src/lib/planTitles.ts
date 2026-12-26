// A working title for every piece on the Content plan, from its keyword, so nobody reads a list of raw lowercase
// searches. The model writes them in batches (api/plan-titles) and they're saved in the piece's `extra.title`. Until one
// is saved, the keyword in title case stands in. The outline's H1 takes over once there is one. Pure.
import type { PlanItem } from "./contentPlan.ts";

/** Google cuts a title off near 60 characters. */
export const TITLE_MAX = 60;
/** Pieces titled in one call. */
export const TITLES_AT_ONCE = 40;

/** What makes a title read as plain search copy. The brief's titles follow it too (writerBrief.ts). */
export const TITLE_RULES = `Say plainly what the page gives, in the words people search. Put the keyword at or near the start, whole, in its correct grammatical form. Use the shape searchers expect: "How to ...", "What Is ...?", "Best ... for ...", "X vs Y: ...", or "Keyword: what the page covers" ("Restaurant Review Management: How It Works and What It Costs"). No hooks, puns, teasers, slogans, drama or promises, and no words like "ultimate", "secrets", "game-changing" or "you need to know". Title Case.`;

const SMALL = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "of", "on", "or", "per", "the", "to", "vs", "via", "with"]);
const CAPS = new Map(["ai", "api", "b2b", "b2c", "cms", "cpc", "crm", "ctr", "erp", "faq", "gdpr", "geo", "hr", "it", "kpi", "llm", "nfc", "nps", "ota", "pdf", "pos", "ppc", "qr", "qsr", "roi", "seo", "sms", "ui", "url", "us", "usa", "uk", "ux"].map((w) => [w, w.toUpperCase()]));
CAPS.delete("it"); // the word far more often than the department
CAPS.delete("us");
for (const w of ["ChatGPT", "SaaS", "YouTube", "TikTok", "LinkedIn", "TripAdvisor", "WhatsApp", "GitHub", "HubSpot", "WordPress", "iPhone", "iOS"]) CAPS.set(w.toLowerCase(), w);

/** A keyword as a title: "ai guest experience restaurants" is "AI Guest Experience Restaurants". */
export function plainTitle(keyword: string): string {
  const words = keyword.trim().split(/\s+/);
  const title = words
    .map((w, i) => {
      const low = w.toLowerCase();
      if (CAPS.has(low)) return CAPS.get(low)!;
      if (w !== low) return w; // someone chose its capitals
      return SMALL.has(low) && i > 0 && i < words.length - 1 ? low : low.charAt(0).toUpperCase() + low.slice(1);
    })
    .join(" ");
  return /^(what|why|when|where|who|which|is|are|can|does|do|should)\b/i.test(title) && !title.endsWith("?") ? `${title}?` : title;
}

type Titled = Pick<PlanItem, "keyword" | "extra">;
export const savedTitle = (p: Titled) => String(p.extra?.title ?? "").trim();
/** What a piece is called before it has an outline or an article. */
export const pieceTitle = (p: Titled) => savedTitle(p) || plainTitle(p.keyword);

export const TITLES_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["titles"],
  properties: { titles: { type: "array", items: { type: "object", additionalProperties: false, required: ["n", "title"], properties: { n: { type: "integer" }, title: { type: "string" } } } } },
};

export type TitleAsk = { keyword: string; intent: string | null; stage: string | null };

export function titlesPrompt(brand: string, list: TitleAsk[]): string {
  return `Write the SEO title for each article on ${brand}'s content plan. Each line is a number, the Google search the article targets and what the searcher wants.

Rules:
- ${TITLE_RULES}
- At most ${TITLE_MAX} characters.
- Never add a number, a year, a price or a claim the search doesn't have, and never ${brand}'s name.
- Two searches that look alike get titles that tell them apart.

${list.map((p, i) => `${i + 1}. ${p.keyword}${p.intent || p.stage ? ` (${[p.intent, p.stage].filter(Boolean).join(", ")})` : ""}`).join("\n")}`;
}

const HYPE = /\b(ultimate|secrets?|game.?chang\w*|must.?(have|know)|you need to know|unlock\w*|supercharge\w*|skyrocket\w*|master(ing)?|revolution\w*|transform\w*|boost\w*|dominat\w*|crush\w*|hacks?|truth about|nobody tells)\b|!/i;
const NUMBERS = /\d+/g;
const stem = (w: string) => w.replace(/(ies|es|s)$/, "");
const stems = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w && !SMALL.has(w)).map(stem);

/** Whether a title is plain search copy for this keyword: its words are there, and nothing punchy or made up is. */
export function goodTitle(title: string, keyword: string): boolean {
  if (!title || title.length > TITLE_MAX + 5) return false;
  // A word the search itself uses is fine: "growth hacks" can be in its own title.
  const search = new Set(keyword.toLowerCase().split(/\s+/));
  if (HYPE.test(title.toLowerCase().split(/\s+/).filter((w) => !search.has(w)).join(" "))) return false;
  const known: string[] = keyword.match(NUMBERS) ?? [];
  if ((title.match(NUMBERS) ?? []).some((n) => !known.includes(n))) return false;
  const have = new Set(stems(title));
  const want = stems(keyword);
  return want.filter((w) => have.has(w)).length >= Math.ceil(want.length * 0.75);
}

/** A title for every keyword in the list, in order. One that breaks the rules falls back to the plain keyword. */
export function cleanTitles(reply: unknown, keywords: string[]): string[] {
  const rows = (reply as { titles?: unknown } | null)?.titles;
  const by = new Map((Array.isArray(rows) ? rows : []).map((r) => [Number(r?.n), String(r?.title ?? "").replace(/\s+/g, " ").replace(/\s*[—–]\s*/g, ": ").trim()]));
  return keywords.map((k, i) => {
    const title = by.get(i + 1) ?? "";
    return goodTitle(title, k) ? title : plainTitle(k);
  });
}
