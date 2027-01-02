// Shared by the server and the browser: markets, stages and the shape of a keyword.
import type { BusinessType } from "./db";

export type Stage = "bofu" | "mofu" | "tofu";
export const STAGES: { id: Stage; label: string; long: string }[] = [
  { id: "bofu", label: "BOFU", long: "Bottom of funnel · ready to buy" },
  { id: "mofu", label: "MOFU", long: "Middle of funnel · comparing options" },
  { id: "tofu", label: "TOFU", long: "Top of funnel · learning" },
];
export const PER_STAGE = 40;

/** Keyword difficulty in words, the way the research pages and their PDFs say it. */
export const kdWord = (kd: number) => (kd < 15 ? "Very easy" : kd < 30 ? "Easy" : kd < 50 ? "Possible" : kd < 70 ? "Difficult" : kd < 85 ? "Hard" : "Very hard");

/** One keyword with its Google numbers. trend is the last 12 months, oldest first. */
export type Keyword = {
  keyword: string;
  volume: number | null;
  kd: number | null;
  cpc: number | null;
  intent: string | null;
  trend: number[];
  serp: string[];
  rank?: number | null;
  url?: string | null;
  etv?: number | null; // estimated monthly visits this ranking brings
};

/** A keyword from Agentic Keyword Research. group joins keywords one page can rank for. competitor: a rival that ranks for it. */
export type AgentKeyword = Keyword & { stage: Stage; theme: string; group: number; lowData?: boolean; competitor?: string | null };
export type AgentGroup = { id: number; primary: string; stage: Stage; theme: string; keywords: string[]; volume: number };
/** An article already on the site that ranks low or not at all, and the keyword to aim it at. */
export type AgentUpdate = Keyword & { stage: Stage; theme: string; page: string };
/** Answers from the plan questionnaire. Every field is optional, so older runs and empty answers still work. */
export type PlanBrief = {
  goal?: "leads" | "traffic" | "ai" | "authority";
  funnel?: "balanced" | "bofu" | "mofu" | "tofu";
  size?: 10 | 30 | 60 | 120;
  difficulty?: "easy" | "mixed" | "hard";
  formats?: string[];
  focus?: string;
  audience?: string;
  avoid?: string;
  rivals?: string;
  updates?: boolean;
  perWeek?: number;
  start?: string;
};
export const GOALS: Record<NonNullable<PlanBrief["goal"]>, string> = {
  leads: "More leads and sales",
  traffic: "More search traffic",
  ai: "Get cited by AI answers",
  authority: "Own a topic",
};
export const FORMATS = ["Blog posts", "How-to guides", "Comparisons", "Alternatives", "Best-of lists", "Landing pages", "Case studies", "Glossary pages"];

/** How many keywords each stage gets for a plan size and funnel focus. */
export function stageCounts(b: PlanBrief | undefined): Record<Stage, number> {
  const total = b?.size ?? PER_STAGE * 3;
  const weights: Record<NonNullable<PlanBrief["funnel"]>, [number, number, number]> = {
    balanced: [1, 1, 1],
    bofu: [3, 1, 1], // 60% BOFU, 20% MOFU, 20% TOFU
    mofu: [1, 2, 1],
    tofu: [1, 1, 2],
  };
  // Ready-to-buy keywords come first: without a choice, 60% of the plan is BOFU.
  const [w1, w2, w3] = weights[b?.funnel ?? "bofu"];
  const sum = w1 + w2 + w3;
  const bofu = Math.round((total * w1) / sum);
  const mofu = Math.round((total * w2) / sum);
  return { bofu, mofu, tofu: Math.max(0, total - bofu - mofu) };
}

export type AgentResult = {
  brief?: PlanBrief;
  themes?: string[];
  keywords?: AgentKeyword[];
  groups?: AgentGroup[];
  updates?: AgentUpdate[];
  sitemap?: { source: string | null; pages: number; articles: number; ranking: number };
  competitors?: { domain: string; keywords: number }[];
  approved?: string[];
  banked?: boolean; // the plan's rows are on the plan (saved by the server since Content v3)
  clusters?: { name: string; pillar: string; pages: number }[]; // Opportunities' clusters from this run
  cost?: number;
};

/** A page on the site, from its sitemap. */
export type SitePage = { url: string; article: boolean };

/**
 * Every country Google's keyword data covers, as DataForSEO Labs location codes (2000 + the ISO number)
 * and the main search language. The 14 most used come first; Global searches the United States.
 */
export const COUNTRIES: { name: string; iso: string; location: number; language: string }[] = [
  { name: "United States", iso: "US", location: 2840, language: "en" },
  { name: "United Kingdom", iso: "GB", location: 2826, language: "en" },
  { name: "Canada", iso: "CA", location: 2124, language: "en" },
  { name: "Australia", iso: "AU", location: 2036, language: "en" },
  { name: "Germany", iso: "DE", location: 2276, language: "de" },
  { name: "France", iso: "FR", location: 2250, language: "fr" },
  { name: "Spain", iso: "ES", location: 2724, language: "es" },
  { name: "Netherlands", iso: "NL", location: 2528, language: "nl" },
  { name: "India", iso: "IN", location: 2356, language: "en" },
  { name: "Singapore", iso: "SG", location: 2702, language: "en" },
  { name: "Vietnam", iso: "VN", location: 2704, language: "vi" },
  { name: "Japan", iso: "JP", location: 2392, language: "ja" },
  { name: "Brazil", iso: "BR", location: 2076, language: "pt" },
  { name: "Mexico", iso: "MX", location: 2484, language: "es" },
  { name: "Algeria", iso: "DZ", location: 2012, language: "ar" },
  { name: "Angola", iso: "AO", location: 2024, language: "pt" },
  { name: "Argentina", iso: "AR", location: 2032, language: "es" },
  { name: "Armenia", iso: "AM", location: 2051, language: "hy" },
  { name: "Austria", iso: "AT", location: 2040, language: "de" },
  { name: "Azerbaijan", iso: "AZ", location: 2031, language: "az" },
  { name: "Bahrain", iso: "BH", location: 2048, language: "ar" },
  { name: "Bangladesh", iso: "BD", location: 2050, language: "bn" },
  { name: "Belgium", iso: "BE", location: 2056, language: "nl" },
  { name: "Bolivia", iso: "BO", location: 2068, language: "es" },
  { name: "Bosnia and Herzegovina", iso: "BA", location: 2070, language: "bs" },
  { name: "Bulgaria", iso: "BG", location: 2100, language: "bg" },
  { name: "Burkina Faso", iso: "BF", location: 2854, language: "fr" },
  { name: "Cambodia", iso: "KH", location: 2116, language: "km" },
  { name: "Cameroon", iso: "CM", location: 2120, language: "fr" },
  { name: "Chile", iso: "CL", location: 2152, language: "es" },
  { name: "Colombia", iso: "CO", location: 2170, language: "es" },
  { name: "Costa Rica", iso: "CR", location: 2188, language: "es" },
  { name: "Croatia", iso: "HR", location: 2191, language: "hr" },
  { name: "Cyprus", iso: "CY", location: 2196, language: "el" },
  { name: "Czechia", iso: "CZ", location: 2203, language: "cs" },
  { name: "Côte d'Ivoire", iso: "CI", location: 2384, language: "fr" },
  { name: "Denmark", iso: "DK", location: 2208, language: "da" },
  { name: "Ecuador", iso: "EC", location: 2218, language: "es" },
  { name: "Egypt", iso: "EG", location: 2818, language: "ar" },
  { name: "El Salvador", iso: "SV", location: 2222, language: "es" },
  { name: "Estonia", iso: "EE", location: 2233, language: "et" },
  { name: "Finland", iso: "FI", location: 2246, language: "fi" },
  { name: "Ghana", iso: "GH", location: 2288, language: "en" },
  { name: "Greece", iso: "GR", location: 2300, language: "el" },
  { name: "Guatemala", iso: "GT", location: 2320, language: "es" },
  { name: "Hong Kong", iso: "HK", location: 2344, language: "zh-TW" },
  { name: "Hungary", iso: "HU", location: 2348, language: "hu" },
  { name: "Indonesia", iso: "ID", location: 2360, language: "id" },
  { name: "Ireland", iso: "IE", location: 2372, language: "en" },
  { name: "Israel", iso: "IL", location: 2376, language: "he" },
  { name: "Italy", iso: "IT", location: 2380, language: "it" },
  { name: "Jordan", iso: "JO", location: 2400, language: "ar" },
  { name: "Kazakhstan", iso: "KZ", location: 2398, language: "ru" },
  { name: "Kenya", iso: "KE", location: 2404, language: "en" },
  { name: "Latvia", iso: "LV", location: 2428, language: "lv" },
  { name: "Lithuania", iso: "LT", location: 2440, language: "lt" },
  { name: "Malaysia", iso: "MY", location: 2458, language: "ms" },
  { name: "Malta", iso: "MT", location: 2470, language: "en" },
  { name: "Moldova", iso: "MD", location: 2498, language: "ro" },
  { name: "Monaco", iso: "MC", location: 2492, language: "fr" },
  { name: "Morocco", iso: "MA", location: 2504, language: "ar" },
  { name: "Myanmar", iso: "MM", location: 2104, language: "en" },
  { name: "New Zealand", iso: "NZ", location: 2554, language: "en" },
  { name: "Nicaragua", iso: "NI", location: 2558, language: "es" },
  { name: "Nigeria", iso: "NG", location: 2566, language: "en" },
  { name: "North Macedonia", iso: "MK", location: 2807, language: "mk" },
  { name: "Norway", iso: "NO", location: 2578, language: "nb" },
  { name: "Pakistan", iso: "PK", location: 2586, language: "en" },
  { name: "Panama", iso: "PA", location: 2591, language: "es" },
  { name: "Paraguay", iso: "PY", location: 2600, language: "es" },
  { name: "Peru", iso: "PE", location: 2604, language: "es" },
  { name: "Philippines", iso: "PH", location: 2608, language: "en" },
  { name: "Poland", iso: "PL", location: 2616, language: "pl" },
  { name: "Portugal", iso: "PT", location: 2620, language: "pt" },
  { name: "Romania", iso: "RO", location: 2642, language: "ro" },
  { name: "Saudi Arabia", iso: "SA", location: 2682, language: "ar" },
  { name: "Senegal", iso: "SN", location: 2686, language: "fr" },
  { name: "Serbia", iso: "RS", location: 2688, language: "sr" },
  { name: "Slovakia", iso: "SK", location: 2703, language: "sk" },
  { name: "Slovenia", iso: "SI", location: 2705, language: "sl" },
  { name: "South Africa", iso: "ZA", location: 2710, language: "en" },
  { name: "South Korea", iso: "KR", location: 2410, language: "ko" },
  { name: "Sri Lanka", iso: "LK", location: 2144, language: "en" },
  { name: "Sweden", iso: "SE", location: 2752, language: "sv" },
  { name: "Switzerland", iso: "CH", location: 2756, language: "de" },
  { name: "Taiwan", iso: "TW", location: 2158, language: "zh-TW" },
  { name: "Thailand", iso: "TH", location: 2764, language: "th" },
  { name: "Tunisia", iso: "TN", location: 2788, language: "ar" },
  { name: "Turkey", iso: "TR", location: 2792, language: "tr" },
  { name: "Ukraine", iso: "UA", location: 2804, language: "uk" },
  { name: "United Arab Emirates", iso: "AE", location: 2784, language: "ar" },
  { name: "Uruguay", iso: "UY", location: 2858, language: "es" },
  { name: "Venezuela", iso: "VE", location: 2862, language: "es" },
];
export const MARKETS: Record<string, { location: number; language: string }> = {
  ...Object.fromEntries(COUNTRIES.map((c) => [c.name, { location: c.location, language: c.language }])),
  Global: { location: 2840, language: "en" },
};
/** Countries Domain Research offers. DataForSEO has no worldwide numbers for a site, so Global isn't one of them. */
export const DOMAIN_COUNTRIES = COUNTRIES.map((c) => c.name);
/** The country Domain Research reads: the one given, or the United States for Global and anything unknown. */
export const domainCountry = (country?: string | null) => (country && country !== "Global" && Object.hasOwn(MARKETS, country) ? country : "United States");
/** Days a site's numbers stay saved before a new lookup reads them again. DataForSEO updates them every week. */
export const DOMAIN_DAYS = 7;
/** Two-letter code for each country, for flags. */
export const ISO: Record<string, string> = Object.fromEntries(COUNTRIES.map((c) => [c.name, c.iso]));
export const marketOf = (country?: string) => MARKETS[country ?? ""] ?? MARKETS["United States"];

/** Funnel stage from Google's search intent, for keywords added by hand. */
export function stageFromIntent(intent: string | null): Stage | null {
  if (intent === "transactional" || intent === "commercial") return "bofu";
  if (intent === "informational") return "tofu";
  return null;
}

/** Search patterns for each stage, by business type. */
export const PATTERNS: Record<Stage, Record<BusinessType, string>> = {
  bofu: {
    saas: `"best X software", "X software for [industry or team]", "X tool", "X platform", "[competitor] alternatives", "[competitor] vs [competitor]", "X pricing", "X software free trial"`,
    service: `"X agency", "X services", "X company", "hire X", "X consultant", "best X agency for [industry]", "X cost", "X pricing", "outsource X"`,
    ecommerce: `"buy X", "best X for [need]", "X for sale", "X reviews", "cheap X", "X under [price]", "[brand] X", "X online"`,
    local: `"X near me", "X in [city]", "best X in [city]", "X cost in [city]", "emergency X", "24 hour X", "affordable X [city]"`,
    marketplace: `"find X", "hire X", "book X", "best X platform", "X marketplace", "X for rent", "X directory"`,
    other: `"best X", "X for [need]", "X pricing", "X cost", "X alternatives", "buy X", "hire X"`,
  },
  mofu: {
    saas: `"how to choose X software", "X features", "X software comparison", "X vs Y" (approaches, not brands), "X examples", "X template", "X checklist", "is X worth it", "types of X software", "X for small business"`,
    service: `"how to choose a X agency", "X agency vs in-house", "what does a X agency do", "X pricing models", "X proposal", "questions to ask a X", "X results", "is X worth it"`,
    ecommerce: `"how to choose X", "X buying guide", "X vs Y" (product types), "types of X", "X size guide", "X materials", "is X worth it", "X for beginners"`,
    local: `"how to choose a X", "what does a X cost", "X vs Y" (service types), "signs you need a X", "questions to ask a X", "how long does X take"`,
    marketplace: `"how to choose a X", "what to look for in a X", "X vs Y", "X rates", "X checklist", "is X safe"`,
    other: `"how to choose X", "X vs Y", "types of X", "X features", "is X worth it", "X checklist"`,
  },
  tofu: {
    saas: `"what is X", "how to X", "X best practices", "X tips", "X strategy", "X examples", "X metrics", "X statistics", "why X matters"`,
    service: `"what is X", "how to X", "X tips", "X strategy", "X mistakes", "X trends", "X statistics", "X guide"`,
    ecommerce: `"how to X", "X ideas", "how to use X", "how to clean X", "X care", "X tips", "what is X", "X benefits"`,
    local: `"how to X", "X tips", "why X", "how often X", "X problems", "diy X", "X signs"`,
    marketplace: `"how to X", "X tips", "X ideas", "what is X", "X guide", "X trends"`,
    other: `"what is X", "how to X", "X tips", "X ideas", "X guide", "why X"`,
  },
};

// ─────────────── planning logic (pure, tested) ───────────────

const SHARED_URLS = 3; // keywords with this many top-10 results in common belong on one page

/** Best keywords first, taking turns across themes so every theme is covered. */
export function pick<T extends Keyword & { theme: string }>(cands: T[], n: number, themes: string[]): T[] {
  const score = (k: Keyword) => (k.volume ?? 0) / ((k.kd ?? 30) + 10);
  const byTheme = new Map(themes.map((t) => [t, cands.filter((c) => c.theme === t).sort((a, b) => score(b) - score(a))]));
  const out: T[] = [];
  while (out.length < n && [...byTheme.values()].some((l) => l.length)) for (const l of byTheme.values()) if (l.length && out.length < n) out.push(l.shift()!);
  return out;
}

/** Union keywords whose top 10 results share enough pages. */
export function groupBySerp(list: AgentKeyword[], serps: Map<string, string[]>): AgentGroup[] {
  const parent = list.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  for (let i = 0; i < list.length; i++) {
    const a = new Set(serps.get(list[i].keyword) ?? []);
    if (!a.size) continue;
    for (let j = i + 1; j < list.length; j++) {
      const shared = (serps.get(list[j].keyword) ?? []).filter((u) => a.has(u)).length;
      if (shared >= SHARED_URLS) parent[root(j)] = root(i);
    }
  }
  const groups = new Map<number, AgentKeyword[]>();
  list.forEach((k, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), k]));
  return [...groups.values()].map((ks, id) => {
    const sorted = [...ks].sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1));
    for (const k of ks) k.group = id;
    return { id, primary: sorted[0].keyword, stage: sorted[0].stage, theme: sorted[0].theme, keywords: sorted.map((k) => k.keyword), volume: ks.reduce((n, k) => n + (k.volume ?? 0), 0) };
  });
}

/** Pieces a week until the brand picks its own pace (`PlanBrief.perWeek`): one every day. */
export const DAILY = 7;

/** Dates (YYYY-MM-DD) for `count` posts at `perWeek` a week from `start`: on weekdays, and on weekends too past 5 a week. */
export function slots(start: Date, perWeek: number, count: number): string[] {
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const out: string[] = [];
  const monday = new Date(start);
  monday.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const pace = Math.min(Math.max(perWeek, 1), DAILY);
  const span = pace > 5 ? DAILY : 5;
  const offsets = Array.from({ length: pace }, (_, i) => Math.floor((i * span) / pace));
  for (let week = 0; out.length < count && week < 520; week++)
    for (const o of offsets) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + week * 7 + o);
      if (d >= start && out.length < count) out.push(iso(d));
    }
  return out;
}

// ─────────────── keyword report (Semrush-style overview) ───────────────

export type KwSummary = {
  keyword: string;
  volume: number | null;
  kd: number | null;
  cpc: number | null;
  competition: number | null;
  intent: string | null;
  otherIntents: string[];
  trend: { month: string; volume: number }[];
  serp: string[];
  results: number | null;
  core: string | null;
  source?: "ads" | "clickstream"; // where the volume came from when Google's keyword data had none
};
/** volume adds up the rows loaded (20 in a report, up to 1,000 in "See all"). */
export type KwList = { total: number; volume: number; rows: KwSummary[] };
export type KwCluster = { name: string; volume: number; count: number; keywords: string[] };
export type SerpRow = { rank: number; url: string; domain: string; title: string; sitelinks: boolean; traffic: number | null; keywords: number | null; aiCited: boolean };
export type KwSerp = {
  features: string[];
  ads: number;
  results: number | null;
  aio: { shown: boolean; cites: { domain: string; url: string; title: string }[] };
  asOf?: string; // when these results were read, on saved ones past their refresh date
  local: { title: string; domain: string; rating: number | null }[];
  rows: SerpRow[];
};
export type KeywordReport = {
  keyword: string;
  country: string;
  device: "desktop" | "mobile";
  overview: KwSummary | null;
  byCountry: { country: string; volume: number | null }[];
  variations: KwList;
  questions: KwList;
  clusters: KwCluster[];
  serp: KwSerp | null;
  cost: number;
  cached: boolean;
};

/**
 * How the full keyword list matches the seed, the way Semrush's Keyword Magic Tool does it.
 *   broad: every word of the seed, in any order and any form, with other words around them.
 *   phrase: the seed's words in the same order, with other words before or after.
 *   exact: the seed as whole words, in the same order and form, with other words before or after.
 *   related: searches with the same meaning that use other words.
 */
export type MatchType = "broad" | "phrase" | "exact" | "related";
export const MATCH_TYPES: { id: MatchType; label: string }[] = [
  { id: "broad", label: "Broad match" },
  { id: "phrase", label: "Phrase match" },
  { id: "exact", label: "Exact match" },
  { id: "related", label: "Related" },
];
export const isMatchType = (v: unknown): v is MatchType => MATCH_TYPES.some((m) => m.id === v);

/** Short words that match almost anything, so they never count as a word to match or a group. */
export const STOPWORDS = new Set(["a", "an", "the", "for", "to", "in", "of", "and", "or", "with", "on", "at", "by", "from", "is", "are", "my", "your", "vs", "do", "does", "it", "this", "that", "i"]);

/** A word cut to the part every form shares: "companies" → "compan", "tools" → "tool". */
export function stem(word: string) {
  if (word.length > 4 && word.endsWith("ies")) return word.slice(0, -3);
  if (word.length > 4 && /(ss|x|z|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

/** The words a broad match needs, up to 4, as stems. Short and filler words are skipped unless they are all there is. */
export function broadWords(seed: string): string[] {
  const words = [...new Set(seed.toLowerCase().split(/\s+/).filter(Boolean))];
  const kept = words.filter((w) => w.length > 1 && !STOPWORDS.has(w));
  return (kept.length ? kept : words).slice(0, 4).map(stem);
}

/** A regex that finds the seed as whole words, for exact match. */
export const exactRegex = (seed: string) => `(^|\\s)${seed.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`;

/** Split "a, b c" into the words or phrases someone typed to include or exclude. */
export const wordList = (text: string) => text.toLowerCase().split(/[,\n]/).map((w) => w.trim().replace(/\s+/g, " ")).filter(Boolean);
const hasWord = (keyword: string, w: string) => ` ${keyword.toLowerCase()} `.includes(` ${w} `) || (!w.includes(" ") && keyword.toLowerCase().split(/\s+/).some((x) => stem(x) === stem(w)));

/** Keep rows that have every include word and none of the exclude words. */
export function filterWords<T extends { keyword: string }>(rows: T[], include: string[], exclude: string[]): T[] {
  if (!include.length && !exclude.length) return rows;
  return rows.filter((r) => include.every((w) => hasWord(r.keyword, w)) && !exclude.some((w) => hasWord(r.keyword, w)));
}

export type WordGroup = { word: string; count: number; volume: number };

/** The words that show up most besides the seed's own, with how many keywords and searches each covers. */
export function wordGroups(rows: { keyword: string; volume: number | null }[], seed: string, max = 40): WordGroup[] {
  const own = new Set(seed.toLowerCase().split(/\s+/).map(stem));
  const groups = new Map<string, WordGroup>();
  for (const r of rows) {
    const seen = new Set<string>();
    for (const w of r.keyword.toLowerCase().split(/\s+/)) {
      const st = stem(w);
      if (w.length < 2 || STOPWORDS.has(w) || own.has(st) || seen.has(st) || /^\d+$/.test(w)) continue;
      seen.add(st);
      const g = groups.get(st) ?? { word: w, count: 0, volume: 0 };
      g.count += 1;
      g.volume += r.volume ?? 0;
      if (w.length < g.word.length) g.word = w; // show the shortest form, like "tool" over "tools"
      groups.set(st, g);
    }
  }
  return [...groups.values()].filter((g) => g.count > 1).sort((a, b) => b.count - a.count || b.volume - a.volume).slice(0, max);
}

/** Group keywords into topics by their core keyword, biggest first. Keywords without one stand alone. */
export function clustersOf(rows: KwSummary[], seed: string, max = 6): KwCluster[] {
  const groups = new Map<string, KwSummary[]>();
  for (const r of rows) {
    const head = (r.core || r.keyword).toLowerCase();
    if (head === seed.toLowerCase()) continue;
    groups.set(head, [...(groups.get(head) ?? []), r]);
  }
  return [...groups.entries()]
    .map(([name, ks]) => ({ name, count: ks.length, volume: ks.reduce((n, k) => n + (k.volume ?? 0), 0), keywords: ks.map((k) => k.keyword) }))
    .sort((a, b) => b.count - a.count || b.volume - a.volume)
    .slice(0, max);
}

// ─────────────── domain research ───────────────

/** The most keywords or sites one bulk analysis takes. */
export const BULK_LIMIT = 500;

/** Clean a pasted list: one item per line or comma, trimmed, lowercased, no repeats, no blanks. */
export function bulkList(text: string | string[]): string[] {
  const parts = Array.isArray(text) ? text.map(String) : text.split(/[\n,;\t]+/);
  return [...new Set(parts.map((x) => x.trim().toLowerCase().replace(/^["']|["']$/g, "").replace(/\s+/g, " ").slice(0, 200)).filter(Boolean))];
}

/** One site or page in a bulk domain analysis. Null numbers mean Google data had nothing for it. */
export type DomainBulkRow = {
  target: string;
  kind: "domain" | "subdomain" | "page";
  keywords: number | null;
  traffic: number | null;
  value: number | null;
  paidKeywords: number | null;
  paidTraffic: number | null;
};

/** One month of a domain on Google: visits, keywords and how many rank in the top 3, 10, 20 and 100. */
export type DomainMonth = { month: string; traffic: number; keywords: number; top3: number; top10: number; top20: number; top100: number };

/** The timeframes a domain's monthly chart can show. Zero months means all of them. */
const MONTH_RANGES = [
  { id: 6, label: "Last 6 months" },
  { id: 12, label: "Last 12 months" },
  { id: 24, label: "Last 2 years" },
  { id: 0, label: "All time" },
];
/** The timeframes that show something more than the one before, for a site with this many months on record. */
export const monthRanges = (months: number) => MONTH_RANGES.filter((_, i) => i === 0 || months > MONTH_RANGES[i - 1].id);

export type DomainReport = {
  domain: string;
  scope?: "domain" | "subdomain" | "subfolder" | "url";
  country: string;
  overview: { keywords: number; traffic: number; top3: number; top10: number; top20: number; top100: number; newKw: number; lostKw: number } | null;
  keywords: Keyword[];
  more?: boolean;
  pages: DomainPage[];
  /** "all": every page that ranks, with all its keywords. "keywords": the pages the loaded keywords rank on, counting those keywords only. */
  pagesFrom: "all" | "keywords";
  competitors: { domain: string; shared: number; keywords: number; traffic: number }[];
  /** The last 12 months on Google, oldest first. Whole domains only. */
  history?: DomainMonth[];
  cost: number;
  cached: boolean;
  /** When the oldest part of these numbers was read (ISO). */
  updated?: string;
};

/**
 * One page of a domain on Google. top is the loaded keyword that brings it the most visits ("" when none of them
 * leads there) and volume that keyword's monthly searches. top10 (its keywords in Google's top 10) comes with
 * a page's own totals only.
 */
export type DomainPage = { url: string; keywords: number; traffic: number; top: string; top10?: number; volume?: number | null };

/** The most ranking pages one Domain Research report lists. */
export const PAGES_MAX = 500;

/** Most visits first, then most searches. */
const byVisits = (a: Keyword, b: Keyword) => (b.etv ?? 0) - (a.etv ?? 0) || (b.volume ?? 0) - (a.volume ?? 0);

/** Group a domain's ranking keywords by page, most traffic first. */
export function pagesOf(rows: Keyword[]): DomainPage[] {
  const by = new Map<string, Keyword[]>();
  for (const r of rows) if (r.url) by.set(r.url, [...(by.get(r.url) ?? []), r]);
  return [...by.entries()]
    .map(([url, ks]) => {
      const top = [...ks].sort(byVisits)[0];
      return { url, keywords: ks.length, traffic: Math.round(ks.reduce((n, k) => n + (k.etv ?? 0), 0)), top: top.keyword, volume: top.volume };
    })
    .sort((a, b) => b.traffic - a.traffic || b.keywords - a.keywords);
}

/**
 * Every page that ranks, with its own totals (all its keywords, not only the loaded ones), in the order given.
 * Each page gets its top keyword from the loaded keywords that lead to it.
 */
export function pageRows(all: { url: string; traffic: number; keywords: number; top10: number }[], keywords: Keyword[]): DomainPage[] {
  const best = keywords.reduce((tops, k) => {
    const now = k.url ? tops.get(k.url) : undefined;
    return k.url && (!now || byVisits(k, now) < 0) ? tops.set(k.url, k) : tops;
  }, new Map<string, Keyword>());
  return all.map((p) => {
    const top = best.get(p.url);
    return { url: p.url, traffic: p.traffic, keywords: p.keywords, top10: p.top10, top: top?.keyword ?? "", volume: top?.volume ?? null };
  });
}

const PERCENT = 100;
/** A site's monthly visits, for page shares: Google's size of the site, or its pages' own sum when there is none. */
export const siteVisits = (pages: DomainPage[], overview: { traffic: number } | null | undefined) => overview?.traffic || pages.reduce((n, p) => n + p.traffic, 0);
/** visits as a percent of total, with one decimal: 2026 of 2836 is 71.4. Null without a total. */
export const shareOf = (visits: number, total: number) => (total ? Number(((visits / total) * PERCENT).toFixed(1)) : null);

/**
 * Pages to add to the Content Plan, as their top keywords: the loaded keyword's row for that page when there is one,
 * then its row for any page, else a row built from the page. skipped counts the pages with no top keyword.
 */
export function pageKeywords(pages: DomainPage[], keywords: Keyword[]): { rows: Keyword[]; skipped: number } {
  const led = pages.filter((p) => p.top);
  const rows = led.map(
    (p): Keyword =>
      keywords.find((k) => k.keyword === p.top && k.url === p.url) ??
      keywords.find((k) => k.keyword === p.top) ?? { keyword: p.top, volume: p.volume ?? null, kd: null, cpc: null, intent: null, trend: [], serp: [], rank: null, url: p.url, etv: null },
  );
  return { rows: [...new Map(rows.map((k) => [k.keyword, k])).values()], skipped: pages.length - led.length };
}

/** One page of the brand's website and how it does on Google now. */
export type PagePerf = { url: string; traffic: number; keywords: number; top3: number; top10: number; topKeyword: string | null; topRank: number | null; topVolume: number | null };

/** How the Content Plan is paced: 3 pieces a week for 12 weeks. The rest wait as ideas. */
export const PLAN_PER_WEEK = 3;
export const PLAN_WEEKS = 12;

/**
 * Order a fresh plan the Perceptric way and give the first 12 weeks their dates.
 * Quick wins first: pages that already rank and only need an update. Then a steady rhythm
 * of mostly ready-to-buy pieces, 3 BOFU for every MOFU and TOFU (60/20/20), so revenue
 * pages ship early and the upper funnel keeps feeding them. Rows past the 12 weeks get no date.
 */
export function schedulePlan<T extends { stage: Stage | null; action?: "new" | "update"; volume: number | null }>(rows: T[], start: Date): (T & { due_date: string | null })[] {
  const byVolume = (a: T, b: T) => (b.volume ?? 0) - (a.volume ?? 0);
  const updates = rows.filter((r) => r.action === "update").sort(byVolume);
  const fresh = rows.filter((r) => r.action !== "update");
  const queue: Record<Stage | "none", T[]> = {
    bofu: fresh.filter((r) => r.stage === "bofu").sort(byVolume),
    mofu: fresh.filter((r) => r.stage === "mofu").sort(byVolume),
    tofu: fresh.filter((r) => r.stage === "tofu").sort(byVolume),
    none: fresh.filter((r) => !r.stage).sort(byVolume),
  };
  const rhythm: (Stage | "none")[] = ["bofu", "bofu", "mofu", "bofu", "tofu"];
  const ordered: T[] = [...updates];
  for (let i = 0; ordered.length < rows.length; i++) {
    const want = rhythm[i % rhythm.length];
    const from = [want, "bofu", "mofu", "tofu", "none"].find((s) => queue[s as Stage | "none"].length) as Stage | "none";
    ordered.push(queue[from].shift()!);
  }
  const dates = slots(start, PLAN_PER_WEEK, Math.min(ordered.length, PLAN_PER_WEEK * PLAN_WEEKS));
  return ordered.map((r, i) => ({ ...r, due_date: dates[i] ?? null }));
}

/** The Monday after today, where a new plan starts. */
export function nextMonday(from = new Date()) {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7));
  return d;
}
