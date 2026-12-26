// Agentic Writer, the brief (docs/content-v2.md, "How one article is made", step 4).
// A topic imported from the Editorial Calendar gets the article research (049) first, then one Claude call writes
// the brief: titles, intent, reader, angle, outline with the sources behind each part, FAQs, internal links, the CTA
// and the interactive modules to build. The research lives inside the brief.
// Pure: the database and the paid calls come in as `store` and `deps` (writerServer.ts), so tests run it offline.
import type { BrandKit } from "./brandKit.ts";
import { voiceText, type BrandVoice } from "./brandVoice.ts";
import { personaText, type WriterPersona } from "./writerPersona.ts";
import { samplesBriefPrompt } from "./writerSamples.ts";
import { isListicle, listicleRules, listicleSlug, listSize, MAX_OPTIONS, optionCount, skeletonHeading } from "./listicle.ts";
import { kindLabel, kindsForPrompt, MODULE_IDS } from "./moduleCatalog.ts";
import { TEMPLATE_KINDS } from "./interactiveTemplates.ts";
import { HEADING_STYLE, rulesText, sampleText } from "./houseRules.ts";
import { samplesText, type StyleSample } from "./styleSamples.ts";
import { activeRules, ownRulesText, type WriterSettings } from "./writerSettings.ts";
import { IMAGE_KINDS } from "./writerImageTypes.ts";
import type { BriefImage, ImageKind } from "./writerImageTypes.ts";
import { domainOf } from "./sources.ts";
import { knowledgeText } from "./writerAgent.ts";
import { cleanCards, cleanNotes, notesPrompt, notesText, type FactNote, type SectionCard, type Shape } from "./articleNotes.ts";
import { groupSearches, offSearchHeadings, searchesText, type Search, type SearchGroup } from "./searchGroups.ts";
import { barOf, type DraftBar } from "./draftTerms.ts";
import { TITLE_MAX, TITLE_RULES } from "./planTitles.ts";

// ─────────────── shapes ───────────────
export type Outcome = { state: "done" } | { state: "failed"; error: string } | { state: "wait"; seconds: number; why: string };

// The kinds of interactive module live in moduleCatalog.ts, with when each helps and how to build it.
export const MODULE_TYPES: readonly string[] = MODULE_IDS;
export type ModuleType = string;
export const MODULE_LABEL: Record<ModuleType, string> = Object.fromEntries(MODULE_IDS.map((id) => [id, kindLabel(id)]));

export type PlannedModule = { type: ModuleType; title: string; purpose: string; placement: string; inputs: string[]; outputs: string[]; data: string; why: string };
export type { BriefImage } from "./writerImageTypes.ts";
/**
 * A tool, company or page the article features (docs/agentic-writing.md, section 4): what it is in one sentence
 * ("Ahrefs is an SEO software that ..."), the facts to use with the sources behind them, and its own page as read
 * after the brief, so the draft writes about it from that page.
 */
export type BriefExample = { name: string; url: string; kind: string; opener: string; facts: string[]; sources: number[]; page?: { title: string; text: string; ok: boolean; error?: string } };
/** `searches`: the real searches this H2 answers (searchGroups.ts). Empty for a topic the top pages share, and in older briefs. */
export type OutlinePart = { h2: string; points: string[]; h3: { title: string; points: string[] }[]; sources: number[]; searches?: string[] };

/** A source the research read, numbered so the outline and the draft can point to it. */
export type ResearchSource = { n: number; url: string; title: string; domain: string; kind: "serp" | "ai" | "example"; position: number | null; words: number };
export type BriefResearch = {
  topPages: string; // what Google's top pages do, in a few lines
  aiAnswers: string; // what the AI answers say and who they cite
  sources: ResearchSource[];
  questions: string[]; // People Also Ask
  engines: string[];
  /** The question searches the outline was built from, with their volumes. Older briefs have none. */
  searches?: Search[];
};

export type WriterBrief = {
  titles: string[];
  h1: string;
  metaDescription: string;
  slug: string;
  searchIntent: string;
  reader: string;
  angle: string;
  wordTarget: number;
  outline: OutlinePart[];
  entities: string[];
  gaps: string[]; // what the top pages miss
  faqs: { question: string; answer: string }[];
  internalLinks: { url: string; anchor: string; where: string }[];
  cta: { text: string; where: string };
  modules: PlannedModule[];
  /** Where an image helps: the H2 it goes under ("intro" for the intro), what it shows, and its alt text. */
  images?: BriefImage[];
  /** The tools, companies or pages the article features, in order. Older briefs have none. */
  examples?: BriefExample[];
  /** Facts the research could not confirm, for a person to check. The draft never states them as fact. */
  checks?: string[];
  /** Draft and Write, Phase 1 (articleNotes.ts): the frozen fact notes, the piece's job, point of view, leading word
   * and shape, and one card per section. Older briefs have none; cardsFrom builds plain cards for them. */
  notes?: FactNote[];
  notesDropped?: number;
  job?: string;
  pov?: string;
  leadingWord?: string;
  shape?: Shape;
  cards?: SectionCard[];
  /** How Google's top pages use the brief's terms and how long they run, for the editor's score (draftTerms.ts).
   * Older briefs have none until the editor asks for it. */
  bar?: DraftBar;
  research: BriefResearch;
  model: string;
  at: string;
};

export type BriefStatus = "generating" | "ready" | "approved" | "failed";
export type BriefRow = {
  id: string;
  workspace_id: string;
  brand_id: string | null;
  site_id: string;
  item_id: string;
  keyword: string;
  research_run_id: string | null;
  status: BriefStatus;
  step: "research" | "writing" | "done";
  brief: WriterBrief | null;
  notes: string;
  note: string | null;
  version: number;
  error: string | null;
};

/** A page the research read, with its text, for the prompts. */
export type SourcePage = { url: string; title: string | null; domain: string; kind: "serp" | "ai" | "example"; position: number | null; words: number; headings: string[]; body: string };
export type ResearchPack = {
  keyword: string;
  pages: SourcePage[];
  questions: { question: string; answer: string | null }[];
  aiOverview: string;
  answers: { engine: string; text: string; cited: string[] }[];
};

/** What the research saved for one run, as the database (and the recorded test topics) hold it. */
export type ResearchRows = {
  run: { keyword: string; paa: { question: string; answer: string | null }[] | null; ai_overview: { text?: string } | null };
  pages: { url: string; final_url: string | null; title: string | null; source: "serp" | "ai"; position: number | null; word_count: number | null; headings: { text: string }[] | null; body: string | null }[];
  answers: { engine: string; answer: string | null; cited: { url: string }[] | null }[];
};

/** The research as the writer reads it. Pages come in the order given (Google's order first, then cited pages). */
export function toPack(r: ResearchRows): ResearchPack {
  return {
    keyword: r.run.keyword,
    pages: r.pages.map((p) => ({
      url: p.url,
      title: p.title,
      domain: domainOf(p.final_url || p.url).replace(/^www\./, ""),
      kind: p.source,
      position: p.position,
      words: p.word_count ?? 0,
      headings: (p.headings ?? []).map((h) => h.text).filter(Boolean),
      body: p.body ?? "",
    })),
    questions: (r.run.paa ?? []).map((q) => ({ question: q.question, answer: q.answer ?? null })),
    aiOverview: r.run.ai_overview?.text ?? "",
    answers: r.answers.filter((a) => a.answer).map((a) => ({ engine: a.engine, text: a.answer!, cited: (a.cited ?? []).map((c) => c.url) })),
  };
}

/** Who the brand is and how it writes. */
export type WriterContext = {
  brand: { name: string; domain: string };
  voice: BrandVoice | null;
  kit: BrandKit | null;
  guidelines: { body: string; links: string[] } | null;
  /** Set when the brand writes from its sample articles (styleSamples.ts): they replace the voice, the rules and the skills. */
  samples?: StyleSample[];
  /** The brand's voice sample (brand_voices.sample_text): how its writing sounds. */
  sample?: string;
  /** The writer persona from onboarding: who writes, the point of view, approved proof, claims to never make. */
  persona?: WriterPersona | null;
  sitemap: string[]; // the brand's own pages, for internal links
  stage?: "bofu" | "mofu" | "tofu" | null; // the piece's funnel stage: BOFU briefs are listicles
  /** The brand's profile as facts the writer may state about the brand: products, customers, features, position,
   * competitors and the team's own facts (writerAgent.ts knowledgeText). */
  profile?: string;
  /** What AI answers say today for the brand's tracked prompts on this topic, and the pages they cite most. */
  ai?: AiView | null;
  /** The brand's Writer settings (writerSettings.ts): its rules and writing skills. Null keeps the defaults. */
  settings?: WriterSettings | null;
  /** The workspace Knowledge pages the writer reads, as one block (knowledgeBlock in writerSettings.ts). */
  knowledge?: string;
};

/** The brand's tracked AI answers that touch a topic (Perception), for the writer to read. Never a source. */
export type AiView = { answers: { engine: string; prompt: string; text: string; named: boolean }[]; cited: { url: string; n: number }[] };

/** The brand's profile, as the brand facts the writer reads. */
export const profileText = (p: Parameters<typeof knowledgeText>[0]) => knowledgeText(p);

const AI_PROMPTS = 3; // tracked prompts read for a topic
const PROMPT_WORD = 2; // words longer than this are compared, less the common ones
const COMMON = new Set(["the", "and", "for", "with", "how", "what", "which", "who", "why", "are", "can", "you", "your", "best", "top", "does", "from", "that", "this", "into"]);
// Anything between words: matches the " " in "small crm", rejects "crm".
const WORD_GAP = /[^\p{L}\p{N}]+/u;

/** The brand's tracked prompts closest to a keyword, by the words they share. */
export function promptsFor(prompts: string[], keyword: string, max = AI_PROMPTS): string[] {
  const words = (t: string) => new Set(t.toLowerCase().split(WORD_GAP).filter((w) => w.length > PROMPT_WORD && !COMMON.has(w)));
  const want = words(keyword);
  return prompts
    .map((p, i) => ({ p, i, n: [...words(p)].filter((w) => want.has(w)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, max)
    .map((x) => x.p);
}

/** What AI answers say about the topic today, and who they cite. They show what to beat; they are never a source. */
export function aiText(brand: string, ai: AiView | null | undefined): string {
  if (!ai || (!ai.answers.length && !ai.cited.length)) return "";
  const answers = ai.answers.map((a) => `--- ${a.engine}, asked "${a.prompt}" (${a.named ? `names ${brand}` : `doesn't name ${brand}`}) ---\n${clip(a.text, 1500)}`).join("\n\n");
  const cited = ai.cited.map((c) => `- ${c.url} (${c.n})`).join("\n");
  return [
    `How AI answers this topic today, from ${brand}'s tracked prompts. Read them to see what AI already says, what it misses and which pages it trusts. Cover what they miss, answer the question more directly than they do and make ${brand}'s case plainly where it fits. They are not sources: never cite them, quote them or take a fact from them.`,
    answers,
    cited ? `Pages AI cites most for these prompts (times cited):\n${cited}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export type BriefStore = {
  brief(id: string): Promise<BriefRow | null>;
  update(id: string, patch: Partial<BriefRow>): Promise<void>;
};
export type BriefDeps = {
  startResearch(b: BriefRow): Promise<string>; // the article research run for the topic, started or reused
  runStatus(runId: string): Promise<{ status: string; error: string | null } | null>;
  research(runId: string): Promise<ResearchPack>;
  context(b: BriefRow): Promise<WriterContext>;
  write(prefix: string, prompt: string, schema: Record<string, unknown>): Promise<unknown>; // one Claude call with the brief schema
  /** The fact notes call (NOTES_SCHEMA). Without it, the brief has no notes and no cards. */
  notes?: (prefix: string, prompt: string) => Promise<unknown>;
  /** Read a featured example's own page (title and text). Without it, examples keep only the research's facts. */
  readPage?: (url: string) => Promise<{ title: string; text: string; ok: boolean; error?: string }>;
  /** The question searches about a keyword, with volumes (kwReport.ts). Without it, H2s come from the top pages alone. */
  searches?: (keyword: string) => Promise<Search[]>;
  model: string;
  now?: () => number;
};

export const POLL_S = 30; // how often the brief job looks at its research while it runs
export const MAX_SOURCES = 16; // pages the prompts read
export const EXCERPT = 4_500; // characters of each page the prompts read
export const JUDGE_EXCERPT = 12_000; // characters of each page the fact check and the information gain check read

// ─────────────── the research as text ───────────────
/** The pages the brief and draft use, best first: Google's results by rank, then the pages AI answers cite. */
export function pickSources(pages: SourcePage[], max = MAX_SOURCES): SourcePage[] {
  const serp = pages.filter((p) => p.kind === "serp").sort((a, b) => (a.position ?? 99) - (b.position ?? 99));
  const ai = pages.filter((p) => p.kind === "ai");
  return [...serp, ...ai].slice(0, max);
}

export const numbered = (pages: SourcePage[]): ResearchSource[] =>
  pages.map((p, i) => ({ n: i + 1, url: p.url, title: (p.title ?? p.url).slice(0, 200), domain: p.domain, kind: p.kind, position: p.position, words: p.words }));

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, "")} …` : s);

/** The brand for a writer that works from sample articles: facts about it and what the team asked for, then the samples. */
function brandFromSamples(c: WriterContext, samples: StyleSample[]): string {
  const k = c.kit;
  return [
    `Brand: ${c.brand.name} (${c.brand.domain})`,
    c.voice?.naming ? `Names: ${c.voice.naming}` : "",
    c.voice?.reader ? `Reader: ${c.voice.reader}` : "",
    c.persona ? personaText(c.persona) : "",
    k ? `Brand Kit: colors primary ${k.colors.primary}, secondary ${k.colors.secondary}, ink ${k.colors.ink}, text ${k.colors.text}; fonts ${k.fonts.heading} for headings, ${k.fonts.body} for text.` : "",
    c.guidelines?.body ? `Brand guidelines:\n${clip(c.guidelines.body, 6000)}` : "",
    c.profile ? `Brand facts (from ${c.brand.name}'s profile; true, and the only facts about ${c.brand.name} itself you may state):\n${clip(c.profile, 6000)}` : "",
    aiText(c.brand.name, c.ai),
    c.knowledge ?? "",
    ownRulesText(c.settings),
    samplesText(samples),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The brand, in the words every prompt starts with. */
export function brandText(c: WriterContext): string {
  if (c.samples) return brandFromSamples(c, c.samples);
  const k = c.kit;
  return [
    `Brand: ${c.brand.name} (${c.brand.domain})`,
    c.voice ? `Brand Voice:\n${voiceText(c.voice)}` : "Brand Voice: not set. Write plainly and confidently, for a smart reader in a hurry.",
    c.persona ? `Writer persona:\n${personaText(c.persona)}` : "",
    k ? `Brand Kit: colors primary ${k.colors.primary}, secondary ${k.colors.secondary}, ink ${k.colors.ink}, text ${k.colors.text}; fonts ${k.fonts.heading} for headings, ${k.fonts.body} for text.` : "",
    c.guidelines?.body ? `Brand guidelines:\n${clip(c.guidelines.body, 6000)}` : "",
    c.profile ? `Brand facts (from ${c.brand.name}'s profile; true, and the only facts about ${c.brand.name} itself you may state):\n${clip(c.profile, 6000)}` : "",
    aiText(c.brand.name, c.ai),
    c.knowledge ?? "",
    sampleText(c.sample ?? ""),
    rulesText(activeRules(c.settings)),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The research every prompt reads: numbered sources with their text, People Also Ask and the AI answers. */
export function researchText(pack: ResearchPack, sources: SourcePage[], excerpt = EXCERPT): string {
  const pages = sources
    .map((p, i) => {
      const heads = p.headings.slice(0, 25).join(" | ");
      return `[${i + 1}] ${p.title ?? p.url}\n${p.url}\n${p.kind === "serp" ? `Google rank ${p.position ?? "?"}` : p.kind === "example" ? "A featured example's own page" : "Cited by an AI answer"} · ${p.words} words\nHeadings: ${heads || "none"}\n${clip(p.body, excerpt)}`;
    })
    .join("\n\n");
  const paa = pack.questions.map((q) => `- ${q.question}${q.answer ? ` (Google's answer: ${clip(q.answer, 300)})` : ""}`).join("\n");
  const answers = pack.answers.map((a) => `--- ${a.engine} ---\n${clip(a.text, 2500)}\nCited: ${a.cited.slice(0, 10).join(", ") || "nothing"}`).join("\n\n");
  return [
    `Keyword: ${pack.keyword}`,
    `Sources (cite them by number):\n\n${pages || "none"}`,
    paa ? `People Also Ask:\n${paa}` : "",
    pack.aiOverview ? `Google AI Overview:\n${clip(pack.aiOverview, 3000)}` : "",
    answers ? `AI answers to the keyword as a question:\n\n${answers}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The stable start of every prompt for a topic: the brand and the research. Claude caches it. */
export const contextPrefix = (c: WriterContext, pack: ResearchPack, sources: SourcePage[], excerpt = EXCERPT) =>
  `You are the senior content strategist and writer for ${c.brand.name}.\n\n${brandText(c)}\n\n${researchText(pack, sources, excerpt)}`;

/**
 * The draft's stable start (Draft and Write, Phase 1): with fact notes on the brief, the writer reads the brand and
 * the frozen notes only, never the raw pages, so every fact it uses is one a note quotes. Older briefs keep the research.
 */
export const draftPrefix = (c: WriterContext, pack: ResearchPack, sources: SourcePage[], b: Pick<WriterBrief, "notes" | "research">) =>
  b.notes ? `You are the senior content writer for ${c.brand.name}.\n\n${brandText(c)}\n\nKeyword: ${pack.keyword}\n\n${notesText(b.notes, b.research.sources)}` : contextPrefix(c, pack, sources);

/**
 * The judge's stable start: the brand, the source pages at length and, with fact notes, the notes. The fact check
 * repairs a sentence from the pages themselves, and the information gain check compares the draft with them.
 */
export const judgePrefix = (c: WriterContext, pack: ResearchPack, sources: SourcePage[], b: Pick<WriterBrief, "notes" | "research">) =>
  `${contextPrefix(c.samples ? { ...c, samples: [] } : c, pack, sources, JUDGE_EXCERPT).replace(/^You are the senior content strategist and writer for/, "You are the senior editor and fact checker for")}${b.notes ? `\n\n${notesText(b.notes, b.research.sources)}` : ""}`;

// ─────────────── the brief call ───────────────
const S = { type: "string" } as const;
const LIST = { type: "array", items: S } as const;
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });

export const BRIEF_SCHEMA = obj({
  titles: LIST,
  h1: S,
  metaDescription: S,
  slug: S,
  searchIntent: S,
  reader: S,
  angle: S,
  wordTarget: { type: "integer" },
  outline: { type: "array", items: obj({ h2: S, searches: LIST, points: LIST, h3: { type: "array", items: obj({ title: S, points: LIST }) }, sources: { type: "array", items: { type: "integer" } } }) },
  entities: LIST,
  gaps: LIST,
  faqs: { type: "array", items: obj({ question: S, answer: S }) },
  internalLinks: { type: "array", items: obj({ url: S, anchor: S, where: S }) },
  cta: obj({ text: S, where: S }),
  modules: { type: "array", items: obj({ type: { type: "string", enum: [...MODULE_TYPES] }, title: S, purpose: S, placement: S, inputs: LIST, outputs: LIST, data: S, why: S }) },
  images: { type: "array", items: obj({ placement: S, kind: { type: "string", enum: IMAGE_KINDS.filter((k) => k !== "featured") }, shows: S, alt: S, url: S, numbers: S, sources: { type: "array", items: { type: "integer" } } }) },
  examples: { type: "array", items: obj({ name: S, url: S, kind: S, opener: S, facts: LIST, sources: { type: "array", items: { type: "integer" } } }) },
  checks: LIST,
  topPages: S,
  aiAnswers: S,
});

/** With fact notes, the brief also returns the piece's job, point of view, leading word, shape and a card per section. */
export const CARD_SCHEMA = obj({ job: S, points: LIST, facts: LIST, words: { type: "integer" }, links: { type: "array", items: obj({ url: S, anchor: S }) } });
export const BRIEF_NOTES_SCHEMA = {
  ...BRIEF_SCHEMA,
  // The new fields come first, so a long reply that runs out of room loses the tail of the old ones, never the intro card.
  required: ["job", "pov", "leadingWord", "shape", "intro", ...BRIEF_SCHEMA.required],
  properties: {
    job: S,
    pov: S,
    leadingWord: S,
    shape: obj({ usual: S, others: LIST, picked: S, why: S }),
    intro: CARD_SCHEMA,
    ...BRIEF_SCHEMA.properties,
    outline: { type: "array", items: obj({ h2: S, searches: LIST, points: LIST, h3: { type: "array", items: obj({ title: S, points: LIST }) }, sources: { type: "array", items: { type: "integer" } }, job: S, facts: LIST, words: { type: "integer" }, links: { type: "array", items: obj({ url: S, anchor: S }) } }) },
  },
};

/** The longest article a brief asks for: a full list of options at a few hundred words each fits. */
export const MAX_WORDS = 12_000;
/** The title options a brief offers on the outline screen. */
export const MAX_TITLES = 5;
/** The most H2s an outline keeps: a listicle's options plus its fixed sections. */
export const MAX_H2S = MAX_OPTIONS + 5;

/**
 * The bar to beat: how Google's top 5 pages are built (length, headings and, for a list, how many options), so the
 * outline's size comes from what ranks instead of a fixed number.
 */
export function barText(sources: SourcePage[]): string {
  const top = sources
    .filter((p) => p.kind === "serp")
    .sort((a, b) => (a.position ?? 99) - (b.position ?? 99))
    .slice(0, 5);
  if (!top.length) return "";
  const lines = top.map((p) => {
    const n = optionCount(p);
    return `- #${p.position ?? "?"} ${p.domain}: ${p.words.toLocaleString("en-US")} words, ${p.headings.length} headings${n ? `, ${n} options listed` : ""}`;
  });
  return `The bar to beat (Google's top pages for this keyword):\n${lines.join("\n")}`;
}

/** The instructions for the brief, after the cached brand and research. */
export function briefPrompt(b: Pick<BriefRow, "keyword" | "notes" | "note">, c: WriterContext, sourceCount: number, factNotes?: string, groups: SearchGroup[] = [], sources: SourcePage[] = []): string {
  const searches = searchesText(groups);
  const bar = barText(sources);
  const links = c.sitemap.slice(0, 150);
  return `${factNotes ? `${factNotes}

` : ""}Write the content brief for an article on "${b.keyword}" for ${c.brand.name}. A writer and an AI will write the draft from it, so it must be complete and exact.
${b.notes ? `\nThe editor's notes:\n${b.notes}\n` : ""}${b.note ? `\nThe editor asked for this change: ${b.note}\n` : ""}
${links.length ? `The brand's own pages (internal links must come from this list):\n${links.join("\n")}\n` : "The brand's sitemap is not known: leave internalLinks empty.\n"}
${searches ? `${searches}\n` : ""}${bar ? `${bar}\n` : ""}
Rules:
- titles: 5 title options, under ${TITLE_MAX} characters. ${TITLE_RULES} h1 is the one that matches the search best.
- metaDescription: under 155 characters. slug: short, lowercase, hyphens.
${isListicle(b.keyword, c.stage) ? `${listicleRules(b.keyword, new Date().getFullYear(), c.brand.name, listSize(b.keyword, sources))}\n` : ""}
- searchIntent: what the searcher wants and the format that serves it, in 1 or 2 sentences.
- reader: who reads this, what they know, and what they want to do next.
- angle: the point of view that makes this article better than the top pages, in 1 or 2 sentences.
- wordTarget: a number, at least what the top pages above use to cover the topic, plus what they miss.
- outline: as many H2s as it takes to match or beat the top pages above: cover every topic most of them cover, plus the gaps, and no padding (a listicle has one H2 per option plus its fixed sections). List them in order, each with 2 to 4 key points (short plain phrases under 12 words that say what the section covers, never source names or "per X"), H3s where useful, and the numbers of the sources [1..${sourceCount}] that back it. Every H2 cites at least one source when one fits. The intro is not an H2.
  Headings are built from what people search, so the page ranks for those searches:
  - Every H2 is one of two things. (a) A search group${searches ? " from the list above" : " from People Also Ask"}: word it as the plainest grammatical form of the group's biggest search, keeping its main words ("what are ai agent" becomes "What are AI agents?", "what are the best practices for lead capture" becomes "Lead capture best practices"), and list the exact searches it answers in searches, copied from the list. (b) A topic that at least 2 of the top Google pages give its own heading: word it the way they do ("Benefits of AI agents", "Types of AI agents"), and leave searches empty.
  - ${HEADING_STYLE}
  - Put the keyword or a close form of it in a few H2s, where it reads naturally.
  - The one exception: a last H2 about ${c.brand.name} (how ${c.brand.name} helps, or uses it), with searches empty, when the brand has something real to say.
  - Never a clever, vague or made-up heading, and never one that names an idea nobody searches ("The parts inside an agentic system", "Where it needs a human"). Write "Key components of agentic AI" or "Challenges of agentic AI" instead.
  - Cover the biggest search groups first. Two groups that ask the same thing in other words share one H2.
  - Order the H2s the way the top pages do: what it is, how it works, its types or parts, benefits, challenges, how to do it or get started, then the brand. (A listicle follows its own shape below.)
  - H3s: the named items the section lists (each type, step, feature or benefit, by name), or smaller searches from the list and People Also Ask.
  - The first point of every H2 is its heading's direct answer in under 25 words, so the draft opens each section with it.
- entities: the people, products, terms and concepts the article must name.
- gaps: what the top pages miss or get wrong, that this article will cover.
- faqs: 3 to 6 questions from People Also Ask and the AI answers, each written as a question that repeats no H2, with a one-line note on what the answer must say.
- internalLinks: up to 4 pages that truly help this reader, each with an anchor of 2 to 5 words and the H2 it goes under, never two under one H2.
- cta: what the reader should do at the end, in ${c.brand.name}'s words, and where it goes.
- modules: interactive modules, only where one does something text, a list or a plain table can't: lets the reader work out their own number, pick the right option or explore layers or a process step by step. Most articles need none or one; never more than two, and never two of the same kind. For each: type (one of the kinds below), a short title, its purpose, placement (the exact H2 it goes after), inputs and outputs (or, for a table, flow, pyramid, stats or matrix, the rows, steps, layers or items in data), and why it helps this reader more than text would. Leave the list empty when nothing earns a module. All data must come from the sources.
  Kinds:
${kindsForPrompt(factNotes ? TEMPLATE_KINDS : undefined)
  .split("\n")
  .map((l) => `  - ${l}`)
  .join("\n")}
- examples: when the article features tools, companies, blogs, sites or pages (a listicle, an examples post, a comparison), one entry for each in the order they appear, and give each its own H2 that contains its name exactly (for a list, "1. Name"). name: as people write it. url: its own page, the homepage or the exact page the article talks about, from the sources or the AI answers. kind: what it is in two or three words ("SEO software", "B2B blog"). opener: one sentence, "{name} is a/an {kind of} company (or software) that {what it does}.", from the sources. facts: 2 to 4 facts the section will use, each from a source, with the source numbers in sources. Leave the list empty when the article features none.
- images: a screenshot under every featured example (one per option in a list), plus 3 to 8 other places an image helps the reader, never two in a row. placement (the exact H2 it goes under, or "intro"), kind, shows (what it shows, in one line), alt (one plain sentence for screen readers). Kinds: screenshot (url: the page to capture; every featured example gets one under its H2), chart (numbers: each value with its label, all from the sources, with their source numbers in sources), steps (a process in order, a cycle, a funnel, levels, stages of growth, a roadmap, or a two by two like a SWOT: say which in shows), comparison (two or three options side by side), checklist (things to check), anatomy (the parts of a page or a thing, labeled). Leave url, numbers and sources empty when the kind doesn't use them. No stock-photo filler and no featured image; that one is made from the H1.
- checks: facts the article would like to use but the sources don't confirm, in one line each, for an editor to check. Empty when there are none.
${factNotes ? `- job: what the reader can do or decide after reading, in one plain sentence under 20 words.
- pov: the one claim this article argues, in one sentence ${c.brand.name} would agree with. It shapes the writing, never the headings.
- leadingWord: leave it empty.
- shape: usual is the structure the top pages share; others are two other shapes; picked is the usual one unless the searches above ask for a part the top pages miss; why names the searches or top pages it follows. Headings follow the rules above whatever the shape.
- The intro opens on the reader's real task or situation, in second person ("If you need...", "You have five minutes before..."), never with a definition, a statistic dump or "In today's world". It says what the reader will get and, when there's a choice to make, what it depends on.
- intro and each outline part are cards: job (what the reader gets from this section, one plain sentence under 15 words), points (2 to 4, written as the outline points are), facts (the ids of the fact notes the section stands on, like "n3"; only ids from the list above), words (its share of wordTarget), links (one at most, from the brand's pages or the sources, with an anchor of 2 to 5 words; none is fine). When notes disagree, settle it yourself: trust the most authoritative source (the official site, the vendor or a standards body over a blog or a roundup) and never flag the conflict. A point no note backs is left out.
- Every number, price, date or claim about a named product in points must come from a fact note cited in facts.
` : ""}- topPages: 3 to 5 sentences on what Google's top pages do: format, length, what they all cover.
- aiAnswers: 2 to 4 sentences on what the AI answers say and which sites they cite.
- Base every fact on the sources. Never invent numbers.`;
}

const str = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const strs = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.map((x) => str(x, n)).filter(Boolean).slice(0, max) : []);
const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter((x) => x && typeof x === "object") : []);
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === b.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** A public-looking http(s) address, or "". The worker checks it again before it opens it. */
export function webUrl(u: string): string {
  try {
    const x = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`);
    if (!/^https?:$/.test(x.protocol) || x.username || x.password || /^\d+(\.\d+){3}$/.test(x.hostname) || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(x.hostname)) return "";
    x.hash = "";
    return x.toString();
  } catch {
    return "";
  }
}

/** Every featured example gets a screenshot of its page under its H2, unless the brief already has one there. */
export function withExampleShots(images: BriefImage[], examples: Pick<BriefExample, "name" | "url">[], h2s: string[]): BriefImage[] {
  const out = [...images];
  for (const e of examples) {
    const h2 = h2s.find((h) => h.toLowerCase().includes(e.name.toLowerCase()));
    if (!h2 || out.some((m) => m.kind === "screenshot" && m.placement === h2)) continue;
    out.push({ placement: h2, kind: "screenshot", shows: `${e.name}: ${e.url}`, alt: `Screenshot of ${e.name}`, url: e.url });
  }
  // In article order, so two never sit next to each other by accident of the list.
  const at = (p: string) => (p === "intro" ? -1 : h2s.indexOf(p));
  return out.sort((a, b) => at(a.placement) - at(b.placement)).slice(0, 30);
}

const linkKey = (u: string) => u.replace(/#.*$/, "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase();

/** Claude's brief, cleaned: lists trimmed, sources and links checked against what the research and sitemap hold. */
export function cleanBrief(x: unknown, research: Omit<BriefResearch, "topPages" | "aiAnswers">, sitemap: string[], meta: { model: string; at: string; keyword: string; stage?: string | null; notes?: FactNote[]; notesDropped?: number }): WriterBrief {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const valid = new Set(research.sources.map((s) => s.n));
  // An H2's searches must be real ones from the list the outline was built from.
  const known = new Set((research.searches ?? []).map((q) => q.keyword.toLowerCase()));
  const outline: OutlinePart[] = arr(o.outline)
    .map((p) => ({
      h2: str(p.h2, 160),
      points: strs(p.points, 400, 8),
      h3: arr(p.h3)
        .map((h) => ({ title: str(h.title, 160), points: strs(h.points, 400, 6) }))
        .filter((h) => h.title)
        .slice(0, 6),
      sources: [...new Set((Array.isArray(p.sources) ? p.sources : []).map(Number).filter((n) => valid.has(n)))].slice(0, 8),
      searches: [...new Set(strs(p.searches, 200, 20).map((q) => q.toLowerCase()).filter((q) => known.has(q)))],
    }))
    .filter((p) => p.h2)
    .slice(0, MAX_H2S);
  const h2s = outline.map((p) => p.h2);
  const pages = new Map(sitemap.map((u) => [linkKey(u), u]));
  const modules: PlannedModule[] = arr(o.modules)
    // Briefs with fact notes plan only the template kinds (interactiveTemplates.ts); older briefs keep free modules.
    .filter((m) => MODULE_TYPES.includes(m.type as ModuleType) && (!meta.notes || (TEMPLATE_KINDS as readonly string[]).includes(String(m.type))))
    .map((m) => {
      const want = str(m.placement, 160);
      const placement = h2s.find((h) => same(h, want)) ?? h2s.find((h) => want && h.toLowerCase().includes(want.toLowerCase())) ?? h2s[Math.min(1, h2s.length - 1)] ?? "";
      return { type: m.type as ModuleType, title: str(m.title, 120), purpose: str(m.purpose, 400), placement, inputs: strs(m.inputs, 200, 10), outputs: strs(m.outputs, 200, 10), data: str(m.data, 3000), why: str(m.why, 400) };
    })
    .filter((m) => m.title)
    .slice(0, 2);
  const examples: BriefExample[] = arr(o.examples)
    .map((e) => ({
      name: str(e.name, 120),
      url: webUrl(str(e.url, 500)),
      kind: str(e.kind, 80),
      opener: str(e.opener, 400),
      facts: strs(e.facts, 400, 6),
      sources: [...new Set((Array.isArray(e.sources) ? e.sources : []).map(Number).filter((n) => valid.has(n)))].slice(0, 8),
    }))
    .filter((e) => e.name && e.url)
    .slice(0, 25);
  const titles = strs(o.titles, 120, MAX_TITLES);
  const h1 = str(o.h1, 160) || titles[0] || meta.keyword;
  const target = Math.round(Number(o.wordTarget));
  return {
    titles: titles.length ? titles : [h1],
    h1,
    metaDescription: str(o.metaDescription, 170),
    // A BOFU piece is a listicle, so its slug is too, whatever came back.
    slug: isListicle(meta.keyword, meta.stage) ? listicleSlug(meta.keyword) || slugify(str(o.slug, 120) || h1) : slugify(str(o.slug, 120) || h1),
    searchIntent: str(o.searchIntent, 600),
    reader: str(o.reader, 600),
    angle: str(o.angle, 600),
    wordTarget: Number.isFinite(target) ? Math.min(MAX_WORDS, Math.max(600, target)) : 1800,
    outline,
    entities: strs(o.entities, 80, 40),
    gaps: strs(o.gaps, 300, 10),
    faqs: arr(o.faqs)
      .map((f) => ({ question: str(f.question, 200), answer: str(f.answer, 500) }))
      .filter((f) => f.question)
      .slice(0, 8),
    internalLinks: arr(o.internalLinks)
      .map((l) => ({ url: pages.get(linkKey(str(l.url, 500))) ?? "", anchor: str(l.anchor, 120), where: str(l.where, 160) }))
      .filter((l) => l.url && l.anchor)
      .slice(0, 8),
    cta: { text: str((o.cta as Record<string, unknown> | undefined)?.text, 300), where: str((o.cta as Record<string, unknown> | undefined)?.where, 160) },
    modules,
    images: withExampleShots(
      arr(o.images)
        .map((m): BriefImage => {
          const want = str(m.placement, 160);
          const placement = /^intro$/i.test(want) ? "intro" : (h2s.find((h) => same(h, want)) ?? h2s.find((h) => want && h.toLowerCase().includes(want.toLowerCase())) ?? "");
          const kind = IMAGE_KINDS.includes(m.kind as ImageKind) && m.kind !== "featured" ? (m.kind as ImageKind) : undefined;
          const url = webUrl(str(m.url, 500));
          const sources = [...new Set((Array.isArray(m.sources) ? m.sources : []).map(Number).filter((n) => valid.has(n)))].slice(0, 8);
          return { placement, shows: str(m.shows, 300), alt: str(m.alt, 200), ...(kind ? { kind } : {}), ...(url ? { url } : {}), ...(str(m.numbers, 1500) ? { numbers: str(m.numbers, 1500) } : {}), ...(sources.length ? { sources } : {}) };
        })
        // A screenshot needs its page; a chart needs numbers with a source.
        .filter((m) => m.placement && m.shows && (m.kind !== "screenshot" || m.url) && (m.kind !== "chart" || (m.numbers && m.sources?.length)))
        .slice(0, 10),
      examples,
      h2s,
    ),
    examples,
    checks: strs(o.checks, 300, 12),
    research: { ...research, topPages: str(o.topPages, 1500), aiAnswers: str(o.aiAnswers, 1500) },
    ...notesPart(o, outline, meta, sitemap, research.sources.map((s) => s.url), Number.isFinite(target) ? Math.min(MAX_WORDS, Math.max(600, target)) : 1800),
    model: meta.model,
    at: meta.at,
  };
}

/** With fact notes: the notes, the piece's job, point of view, leading word and shape, and its checked cards. */
function notesPart(o: Record<string, unknown>, outline: OutlinePart[], meta: { keyword: string; notes?: FactNote[]; notesDropped?: number }, sitemap: string[], sources: string[], wordTarget: number): Partial<WriterBrief> {
  if (!meta.notes) return {};
  const raw = arr(o.outline);
  // One card per kept outline part, matched by its H2, after the intro card.
  const parts = outline.map((p) => ({ ...(raw.find((r) => same(str(r.h2, 160), p.h2)) ?? {}), h2: p.h2 }));
  const cards = cleanCards([{ ...((o.intro && typeof o.intro === "object" ? o.intro : {}) as Record<string, unknown>), key: "intro", h2: "" }, ...parts.map((p, i) => ({ ...p, key: `h2-${i}` }))], {
    notes: meta.notes,
    keyword: meta.keyword,
    wordTarget,
    sitemap,
    sources,
  });
  // A card that came back with no points takes its outline part's points, or its H3 titles (seen once in 20 topics).
  for (const c of cards) {
    const part = c.key === "intro" ? null : outline[Number(c.key.slice(3))];
    if (!c.points.length && part) c.points = (part.points.length ? part.points : part.h3.map((h) => h.title)).slice(0, 8);
  }
  const sh = (o.shape && typeof o.shape === "object" ? o.shape : {}) as Record<string, unknown>;
  return {
    notes: meta.notes,
    notesDropped: meta.notesDropped ?? 0,
    job: str(o.job, 300),
    pov: str(o.pov, 300),
    leadingWord: str(o.leadingWord, 60),
    shape: { usual: str(sh.usual, 300), others: strs(sh.others, 300, 2), picked: str(sh.picked, 300), why: str(sh.why, 300) },
    cards,
  };
}

// ─────────────── the job ───────────────
/**
 * Run (or resume) a brief as far as it can go now. While the research runs, it waits without paying anything;
 * once the research is done, one Claude call writes the brief and it is saved in one write.
 */
export async function runBrief(store: BriefStore, deps: BriefDeps, id: string, version?: number): Promise<Outcome> {
  const now = deps.now ?? Date.now;
  const b = await store.brief(id);
  if (!b) return { state: "failed", error: "This brief was deleted." };
  if (b.status !== "generating" || (version !== undefined && b.version !== version)) return { state: "done" }; // finished, or a newer Regenerate took over
  const fail = async (error: string): Promise<Outcome> => {
    await store.update(id, { status: "failed", error: error.slice(0, 1000) });
    return { state: "failed", error };
  };

  // Step 1: the article research. Starting it is free; waiting on it never uses up an attempt.
  let runId = b.research_run_id;
  if (b.step === "research") {
    if (!runId) {
      runId = await deps.startResearch(b);
      await store.update(id, { research_run_id: runId });
    }
    const run = await deps.runStatus(runId);
    if (!run) {
      // The run was deleted: start a new one next time.
      await store.update(id, { research_run_id: null });
      return { state: "wait", seconds: 1, why: "research restarted" };
    }
    if (run.status === "failed") return fail(`The research didn't finish: ${run.error ?? "unknown error"}`);
    if (run.status !== "done") return { state: "wait", seconds: POLL_S, why: "research running" };
    await store.update(id, { step: "writing" });
  }
  if (!runId) return fail("This brief has no research.");

  // Step 2: the brief, in one call. The brand and the research are the cached prefix.
  const [pack, ctx] = await Promise.all([deps.research(runId), deps.context(b)]);
  const sources = pickSources(pack.pages);
  if (!sources.length) return fail("The research read no pages.");
  const prefix = contextPrefix(ctx, pack, sources);
  // Draft and Write, Phase 1: the fact notes first. Each must quote its page word for word (articleNotes.ts).
  let notes: { notes: FactNote[]; dropped: number } | null = null;
  if (deps.notes) {
    const rawNotes = await deps.notes(prefix, notesPrompt(b.keyword, sources.length));
    notes = cleanNotes(rawNotes, sources.map((p, i) => ({ n: i + 1, url: p.url, body: p.body })));
  }
  const factNotes = notes ? notesText(notes.notes, numbered(sources)) : undefined;
  // Search-led headings: the question searches about the keyword plus People Also Ask, grouped by what they ask.
  // A failed lookup never stops the brief; its H2s then come from People Also Ask and the top pages.
  const asked = deps.searches ? await deps.searches(b.keyword).catch(() => [] as Search[]) : [];
  const groups = groupSearches([...asked, ...pack.questions.map((q) => ({ keyword: q.question, volume: null }))]);
  const research = {
    sources: numbered(sources),
    questions: pack.questions.map((q) => q.question).slice(0, 10),
    engines: pack.answers.map((a) => a.engine),
    searches: groups.flatMap((g) => g.searches),
  };
  const meta = { model: deps.model, at: new Date(now()).toISOString(), keyword: b.keyword, stage: ctx.stage, ...(notes ? { notes: notes.notes, notesDropped: notes.dropped } : {}) };
  const schema = notes ? BRIEF_NOTES_SCHEMA : BRIEF_SCHEMA;
  const prompt = ctx.samples && factNotes ? samplesBriefPrompt(b, ctx, factNotes, groups, sources) : briefPrompt(b, ctx, sources.length, factNotes, groups, sources);
  const headings = sources.filter((p) => p.kind === "serp").slice(0, 5).map((p) => p.headings);
  // A listicle's fixed H2s (quick overview, compared, each "N. Name", how to choose) follow its shape, not searches.
  const listicle = isListicle(b.keyword, ctx.stage);
  const offOf = (outline: OutlinePart[]) => offSearchHeadings(listicle ? outline.filter((o) => !skeletonHeading(o.h2)) : outline, headings, ctx.brand.name, b.keyword);
  let brief = cleanBrief(await deps.write(prefix, prompt, schema), research, ctx.sitemap, meta);
  // An H2 that matches no search and no heading the top pages share goes back once, named, to be replaced.
  // A brand that writes from samples titles its sections the way they do, so its headings are left alone.
  const off = ctx.samples ? [] : offOf(brief.outline);
  if (off.length && brief.outline.length) {
    const again = cleanBrief(await deps.write(prefix, `${prompt}\n\n${retryNote(off)}`, schema), research, ctx.sitemap, meta);
    if (again.outline.length && offOf(again.outline).length < off.length) brief = again;
  }
  if (!brief.outline.length) return fail("The brief came back without an outline. Regenerate it.");
  if (deps.readPage && brief.examples?.length) Object.assign(brief, await readExamples(brief, deps.readPage));
  brief.bar = barOf(brief.entities, pack.pages, brief.research.sources, pack.answers, new Date(now()));
  await store.update(id, { brief, status: "ready", step: "done", error: null });
  return { state: "done" };
}

/** The second try's note: which H2s broke the heading rules. */
export const retryNote = (off: string[]) =>
  `Your last outline had H2s that match no search and no heading the top pages share: ${off.map((h) => `"${h}"`).join(", ")}. Write the whole brief again. Replace each of those H2s with a search group from the list (with its searches) or a topic at least 2 of the top pages give its own heading, following the heading rules.`;

export const EXAMPLE_TEXT = 4_000; // characters of each example's page the brief keeps
export const PRICING_TEXT = 3_000; // characters of its pricing page

/** The pricing page on an example's own site: https://acme.com/pricing. Null for an address that isn't a site. */
export function pricingUrl(url: string): string | null {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? `${u.origin}/pricing` : null;
  } catch {
    return null;
  }
}

/**
 * Read every featured example's own page, six at a time, and add the ones read to the sources, numbered after the
 * research's. A page that fails is kept with its error; the draft then writes from the research's facts only.
 */
export async function readExamples(b: WriterBrief, read: NonNullable<BriefDeps["readPage"]>): Promise<Pick<WriterBrief, "examples" | "research">> {
  const list = b.examples ?? [];
  const pages: NonNullable<BriefExample["page"]>[] = new Array(list.length);
  for (let i = 0; i < list.length; i += 6)
    await Promise.all(
      list.slice(i, i + 6).map(async (e, k) => {
        const fail = (err: unknown) => ({ title: "", text: "", ok: false, error: err instanceof Error ? err.message : String(err) });
        // Its own page, and its pricing page so plans and prices come from the source (listicles compare pricing).
        const [p, price] = await Promise.all([read(e.url).catch(fail), pricingUrl(e.url) ? read(pricingUrl(e.url)!).catch(fail) : Promise.resolve(null)]);
        const pricing = price?.ok && price.text ? `\n\nPricing page (${pricingUrl(e.url)}):\n${price.text.slice(0, PRICING_TEXT)}` : "";
        const text = `${p.text.slice(0, EXAMPLE_TEXT)}${pricing}`;
        pages[i + k] = { title: p.title.slice(0, 200), text, ok: (p.ok && p.text.length > 0) || Boolean(pricing), ...(p.error && !pricing ? { error: p.error.slice(0, 300) } : {}) };
      }),
    );
  const sources = [...b.research.sources];
  const known = new Set(sources.map((s) => s.url));
  const examples = list.map((e, i) => {
    const page = pages[i];
    if (page.ok && !known.has(e.url)) {
      const n = sources.length + 1;
      sources.push({ n, url: e.url, title: page.title || e.name, domain: new URL(e.url).hostname.replace(/^www\./, ""), kind: "example", position: null, words: page.text.split(/\s+/).filter(Boolean).length });
      known.add(e.url);
      return { ...e, page, sources: [...new Set([...e.sources, n])] };
    }
    return { ...e, page };
  });
  return { examples, research: { ...b.research, sources } };
}

// ─────────────── the queue ───────────────
export type Queue = {
  finish(id: number): Promise<void>;
  retry(id: number, why: string, seconds: number, opts: { count: boolean; payload?: Record<string, unknown> }): Promise<void>;
};

/** The writer's rounds after a job's own tries: wait 30 minutes and try once more, then 2 hours and once more. */
export const WRITER_ROUNDS = [1800, 7200] as const;

/**
 * Run one step of a writer job and put the job back or finish it. Waiting (research running, the next section)
 * goes back on the queue without using up an attempt. An error is thrown back to the worker, which retries it
 * with a growing wait, until the last attempt. Then each of rounds (seconds) waits and tries once more, so a
 * provider that is down for an hour doesn't leave the piece stuck. After the last round, onLast marks it failed.
 */
export async function drive(
  job: { id: number; attempts: number; max_attempts: number; payload?: Record<string, unknown> },
  q: Queue,
  step: () => Promise<Outcome>,
  onLast: (error: string) => Promise<void>,
  rounds: readonly number[] = [],
) {
  let out: Outcome;
  try {
    out = await step();
  } catch (e) {
    if (job.attempts < job.max_attempts) throw e;
    const why = e instanceof Error ? e.message : String(e);
    const round = Number(job.payload?.round ?? 0) || 0;
    if (round < rounds.length) return q.retry(job.id, why, rounds[round], { count: false, payload: { ...job.payload, round: round + 1 } });
    await onLast(why);
    return q.finish(job.id);
  }
  if (out.state === "wait") return q.retry(job.id, out.why, out.seconds, { count: false });
  return q.finish(job.id);
}

// ─────────────── editing ───────────────
const txt = (v: unknown, n: number, fallback: string) => (typeof v === "string" ? v.slice(0, n) : fallback);
const lines = (v: unknown, n: number, fallback: string[]) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 600)).slice(0, n) : fallback);
const rows = (v: unknown): Record<string, unknown>[] | null => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === "object") : null);

/**
 * A person's edits to a brief. Only the parts a writer plans with change: titles, the plan fields, the outline,
 * gaps, entities, FAQs and the CTA. The research, modules, internal links and model stay as the brief was written.
 * Anything missing or of the wrong type keeps its old value; source numbers must point to sources the research read.
 */
export function editBrief(old: WriterBrief, patch: unknown): WriterBrief {
  const p = patch && typeof patch === "object" ? (patch as Record<string, unknown>) : {};
  const known = new Set(old.research.sources.map((s) => s.n));
  const outline = rows(p.outline);
  const faqs = rows(p.faqs);
  const cta = p.cta && typeof p.cta === "object" ? (p.cta as Record<string, unknown>) : null;
  const target = Number(p.wordTarget);
  const next: WriterBrief = {
    ...old,
    titles: lines(p.titles, 10, old.titles),
    h1: txt(p.h1, 200, old.h1),
    metaDescription: txt(p.metaDescription, 320, old.metaDescription),
    slug: txt(p.slug, 120, old.slug).replace(/^\/+/, ""),
    searchIntent: txt(p.searchIntent, 600, old.searchIntent),
    reader: txt(p.reader, 600, old.reader),
    angle: txt(p.angle, 1000, old.angle),
    wordTarget: Number.isFinite(target) && target >= 100 ? Math.min(Math.round(target), 20000) : old.wordTarget,
    outline: outline
      ? outline.slice(0, 30).map((o, i) => ({
          h2: txt(o.h2, 200, old.outline[i]?.h2 ?? ""),
          points: lines(o.points, 30, old.outline[i]?.points ?? []),
          h3: (rows(o.h3) ?? []).slice(0, 15).map((h) => ({ title: txt(h.title, 200, ""), points: lines(h.points, 20, []) })),
          sources: (Array.isArray(o.sources) ? o.sources : (old.outline[i]?.sources ?? [])).map(Number).filter((n) => known.has(n)),
        }))
      : old.outline,
    gaps: lines(p.gaps, 20, old.gaps),
    entities: lines(p.entities, 40, old.entities),
    faqs: faqs ? faqs.slice(0, 20).map((f) => ({ question: txt(f.question, 300, ""), answer: txt(f.answer, 1500, "") })).filter((f) => f.question.trim()) : old.faqs,
    cta: cta ? { text: txt(cta.text, 300, old.cta.text), where: txt(cta.where, 300, old.cta.where) } : old.cta,
    // Images can be removed or reworded; a new one must be one the brief already had, so nothing unchecked slips in.
    ...(rows(p.images)
      ? {
          images: (rows(p.images) ?? [])
            .map((m) => {
              const was = (old.images ?? []).find((o) => o.placement === m.placement && (o.kind ?? "") === (m.kind ?? "") && (o.url ?? "") === (m.url ?? ""));
              return was ? { ...was, shows: txt(m.shows, 300, was.shows), alt: txt(m.alt, 200, was.alt) } : null;
            })
            .filter((m): m is BriefImage => m !== null),
        }
      : {}),
    ...(Array.isArray(p.checks) ? { checks: lines(p.checks, 20, old.checks ?? []) } : {}),
    ...editCards(old, p),
  };
  // Older briefs have no cards, so editCards leaves their modules alone: a module turned off still goes.
  if (!old.cards && Array.isArray(p.removeModules)) {
    const drop = new Set((p.removeModules as unknown[]).map(String));
    next.modules = next.modules.filter((m) => !drop.has(m.title));
  }
  if (!old.cards && Array.isArray(p.removeImages)) {
    const drop = new Set((p.removeImages as unknown[]).map(String));
    next.images = next.images?.filter((m) => !drop.has(`${m.placement}|${m.kind ?? ""}|${m.shows}`));
  }
  const edited = Array.isArray(p.visuals) ? editVisuals(next, rows(p.visuals) ?? []) : next;
  return Array.isArray(p.sections) ? editSections(edited, p.sections) : edited;
}

/**
 * Rewording a planned visual from its card on the outline screen: an image's description and alt text, or a module's
 * title and purpose. Each entry names the visual by the id visualsOf gives it ("placement|kind|shows" for an image,
 * the title for a module). Its kind, place and data stay, so nothing new or unchecked slips in.
 */
function editVisuals(b: WriterBrief, edits: Record<string, unknown>[]): WriterBrief {
  const find = (kind: string, id: string) => edits.find((e) => e.kind === kind && e.id === id);
  return {
    ...b,
    images: b.images?.map((m) => {
      const e = find("image", `${m.placement}|${m.kind ?? ""}|${m.shows}`);
      return e ? { ...m, shows: txt(e.shows, 300, m.shows).trim() || m.shows, alt: txt(e.alt, 200, m.alt) } : m;
    }),
    modules: b.modules.map((m) => {
      const e = find("module", m.title);
      return e ? { ...m, title: txt(e.title, 200, m.title).trim() || m.title, purpose: txt(e.purpose, 600, m.purpose) } : m;
    }),
  };
}

/**
 * The outline's sections in a new order, from the Writer's outline card in Zippie: each entry names the old section it
 * keeps (`from`, its index) or none for a new one, with its heading and, when given, its subheadings. Sections left out
 * are removed with the images and modules placed under them; a renamed section takes its images and modules along.
 * Cards follow their sections and are numbered again ("h2-0", "h2-1", ...), so the draft keeps each card's facts.
 */
export function editSections(b: WriterBrief, sections: unknown[]): WriterBrief {
  const list = (rows(sections) ?? [])
    .slice(0, 30)
    .map((x) => {
      const n = x.from === null || x.from === undefined || x.from === "" ? null : Number(x.from);
      const from = n !== null && Number.isInteger(n) && b.outline[n] ? n : null;
      return { from, h2: txt(x.h2, 200, "").trim(), h3: Array.isArray(x.h3) ? lines(x.h3, 15, []).map((t) => t.trim()).filter(Boolean) : null };
    })
    // A section is kept once, and a new one needs a heading.
    .filter((x, i, all) => (x.from === null ? Boolean(x.h2) : all.findIndex((y) => y.from === x.from) === i));
  if (!list.length) return b;
  const outline: OutlinePart[] = list.map((x) => {
    const was = x.from !== null ? b.outline[x.from] : null;
    const h3 = x.h3 ? x.h3.map((title, k) => ({ title, points: was?.h3.find((h) => h.title === title)?.points ?? was?.h3[k]?.points ?? [] })) : (was?.h3 ?? []);
    return was ? { ...was, h2: x.h2 || was.h2, h3 } : { h2: x.h2, points: [], h3, sources: [], searches: [] };
  });
  const kept = new Set(list.map((x) => x.from).filter((x): x is number => x !== null));
  const gone = new Set(b.outline.filter((_, i) => !kept.has(i)).map((o) => o.h2));
  const renamed = new Map(list.flatMap((x, i) => (x.from !== null ? [[b.outline[x.from].h2, outline[i].h2] as const] : [])));
  const moveTo = (placement: string) => (placement === "intro" ? "intro" : gone.has(placement) && !renamed.has(placement) ? null : (renamed.get(placement) ?? placement));
  const images = b.images?.flatMap((m) => {
    const at = moveTo(m.placement);
    return at ? [{ ...m, placement: at }] : [];
  });
  const modules = b.modules.flatMap((m) => {
    const at = moveTo(m.placement);
    return at ? [{ ...m, placement: at }] : [];
  });
  // A featured example goes with its section: one whose section was removed is dropped.
  const has = (h: string, name: string) => h.toLowerCase().includes(name.toLowerCase());
  const examples = b.examples?.filter((e) => outline.some((o) => has(o.h2, e.name)) || ![...gone].some((h) => has(h, e.name)));
  const each = Math.max(100, Math.round(b.wordTarget / Math.max(1, outline.length + 1)));
  const cards = b.cards
    ? [
        ...b.cards.filter((c) => c.key === "intro"),
        ...outline.map((o, i) => {
          const x = list[i];
          const was = x.from !== null ? b.cards!.find((c) => c.key === `h2-${x.from}`) : undefined;
          return was ? { ...was, key: `h2-${i}`, h2: o.h2 } : { key: `h2-${i}`, h2: o.h2, job: "", points: [], facts: [], visual: null, words: each, links: [], gaps: [] };
        }),
      ]
    : b.cards;
  return { ...b, outline, images, modules, examples, cards };
}

/**
 * Card edits from the outline screen: a heading, points and gaps can change; a fact can be dropped but never added
 * (only the card's own notes stay); a visual can be turned off or on; an interactive module can be removed. A new
 * heading also renames the outline part, the images under it and its modules, so the draft follows the edit.
 */
function editCards(old: WriterBrief, p: Record<string, unknown>): Partial<WriterBrief> {
  const edits = rows(p.cards);
  if (!edits || !old.cards) return {};
  const outline = old.outline.map((o) => ({ ...o }));
  let images = old.images ? old.images.map((m) => ({ ...m })) : old.images;
  let modules = old.modules.map((m) => ({ ...m }));
  const cards = old.cards.map((c) => {
    const e = edits.find((x) => x.key === c.key);
    if (!e) return c;
    const h2 = c.key === "intro" ? "" : txt(e.h2, 200, c.h2) || c.h2;
    if (h2 !== c.h2) {
      const i = Number(c.key.replace("h2-", ""));
      if (outline[i]) outline[i].h2 = h2;
      images = images?.map((m) => (m.placement === c.h2 ? { ...m, placement: h2 } : m));
      modules = modules.map((m) => (m.placement === c.h2 ? { ...m, placement: h2 } : m));
    }
    const facts = Array.isArray(e.facts) ? c.facts.filter((f) => (e.facts as unknown[]).includes(f)) : c.facts;
    const visual = c.visual && typeof e.visualOn === "boolean" ? { ...c.visual, on: e.visualOn } : c.visual;
    return { ...c, h2, points: lines(e.points, 12, c.points), gaps: lines(e.gaps, 8, c.gaps), facts, visual };
  });
  if (Array.isArray(p.removeModules)) {
    const drop = new Set((p.removeModules as unknown[]).map(String));
    modules = modules.filter((m) => !drop.has(m.title));
  }
  if (Array.isArray(p.removeImages)) {
    const drop = new Set((p.removeImages as unknown[]).map(String));
    images = images?.filter((m) => !drop.has(`${m.placement}|${m.kind ?? ""}|${m.shows}`));
  }
  return { cards, outline, images, modules };
}
