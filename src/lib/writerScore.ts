// Draft and Write, Phase 0 (docs/draft-and-write-build.md): what we measure on every article the writer makes for
// the 20 recorded topics. Today's writer sets the baseline; each later phase has to beat it.
// Pure: an article's sections and the research behind it in, numbers out.
import { allowedTerms } from "./houseLint.ts";
import { lintDraft } from "./houseRules.ts";
import type { ResearchPack } from "./writerBrief.ts";
import type { Section } from "./writerDraft.ts";

export type Score = {
  words: number;
  sections: number;
  /** House rule findings left in the finished text, in total and by rule. */
  lint: number;
  lintRules: Record<string, number>;
  /** Numbers with a currency sign or a percent, or of three digits and more (years left out), and those the research doesn't have. */
  numbers: number;
  unsourced: string[];
  /** Links in the text, and those that are neither a source page nor one of the brand's own pages. */
  links: number;
  strayLinks: string[];
  images: number;
  modules: number;
};

const blockText = (b: Section["blocks"][number]) => [b.text, ...b.items, ...b.rows.flat()].filter(Boolean).join(" ");
const plain = (t: string) => t.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\*\*?/g, "");

/** The numbers that need a source: money, percents and numbers of three digits and more, without years. */
export function checkedNumbers(text: string): string[] {
  const out: string[] = [];
  for (const m of plain(text).replace(/(\d),(?=\d{3}\b)/g, "$1").matchAll(/[$€£]\s?\d+(?:\.\d+)?|\d+(?:\.\d+)?\s?%|\b\d{3,}(?:\.\d+)?\b/g)) {
    const n = m[0].replace(/[$€£%\s]/g, "").replace(/\.0+$/, "");
    if (/^(19|20)\d\d$/.test(n) && !/[$€£%]/.test(m[0])) continue; // a year
    out.push(n);
  }
  return out;
}

/** Every number in a text, written the same way (no thousands commas, no trailing .0). */
const allNumbers = (text: string) => new Set([...text.replace(/(\d),(?=\d{3}\b)/g, "$1").matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0].replace(/\.0+$/, "")));

/** All the research text a fact may come from. */
export const researchText = (pack: ResearchPack) =>
  [...pack.pages.map((p) => p.body), ...pack.questions.flatMap((q) => [q.question, q.answer ?? ""]), pack.aiOverview, ...pack.answers.map((a) => a.text)].join("\n");

const urlKey = (u: string) => u.replace(/#.*$/, "").replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "").toLowerCase();

export function scoreArticle(
  sections: Section[],
  pack: ResearchPack,
  opts: { sitemap?: string[]; brandDomain?: string; examples?: { name: string }[]; images?: number; modules?: number } = {},
): Score {
  const text = sections.map((s) => [s.h2, ...s.blocks.map(blockText)].join("\n")).join("\n");
  const words = plain(text).split(/\s+/).filter(Boolean).length;
  // Words from the article's own topic are never findings (houseLint.ts).
  const findings = lintDraft(sections, opts.examples ?? [], allowedTerms([pack.keyword, ...(opts.examples ?? []).map((e) => e.name)]));
  const lintRules: Record<string, number> = {};
  for (const f of findings) lintRules[f.rule] = (lintRules[f.rule] ?? 0) + 1;
  const have = allNumbers(researchText(pack));
  const nums = checkedNumbers(text);
  const allowed = new Set([...pack.pages.map((p) => urlKey(p.url)), ...(opts.sitemap ?? []).map(urlKey)]);
  const links = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]);
  const own = (u: string) => Boolean(opts.brandDomain) && urlKey(u).startsWith(opts.brandDomain!.replace(/^www\./, "").toLowerCase());
  return {
    words,
    sections: sections.length,
    lint: findings.length,
    lintRules,
    numbers: nums.length,
    unsourced: [...new Set(nums.filter((n) => !have.has(n)))],
    links: links.length,
    strayLinks: [...new Set(links.filter((u) => !allowed.has(urlKey(u)) && !own(u)))],
    images: opts.images ?? 0,
    modules: opts.modules ?? 0,
  };
}

/** Totals across topics, for the baseline table. */
export function sumScores(list: Score[]) {
  const n = list.length || 1;
  const total = (f: (s: Score) => number) => list.reduce((a, s) => a + f(s), 0);
  return {
    articles: list.length,
    wordsAvg: Math.round(total((s) => s.words) / n),
    lintPerArticle: Math.round((total((s) => s.lint) / n) * 10) / 10,
    unsourcedNumbers: total((s) => s.unsourced.length),
    checkedNumbers: total((s) => s.numbers),
    strayLinks: total((s) => s.strayLinks.length),
    imagesAvg: Math.round((total((s) => s.images) / n) * 10) / 10,
    modulesAvg: Math.round((total((s) => s.modules) / n) * 10) / 10,
  };
}

// ─────────────── usefulness ───────────────
// What a reader gets, beyond the house rules: the questions people ask that the article answers, the brief's names it
// uses, how often it cites, and the judge's and the score's verdicts from the run (writerDraft.ts styled.review).

export type Usefulness = {
  /** People Also Ask questions, and those the article answers (most of a question's words appear in it). */
  questions: number;
  answered: number;
  /** The brief's entities, and those the article names. */
  entities: number;
  entitiesUsed: number;
  /** Links to a source page per 1,000 words. */
  citesPer1k: number;
  /** The draft's score (draftScore.ts, 0 to 100) and the judge's information gain (0 to 10), when the run had them. */
  draftScore: number | null;
  gain: number | null;
  /** Lines the fact check repaired from the sources, and lines it cut. */
  repaired: number;
  cut: number;
  faqSchema: boolean;
  proof: "Ship" | "Hold" | null;
};

const ANSWERED = 0.6; // share of a question's words the article must use
const QUESTION_WORD = 3; // words longer than this count
const PER_K = 1000;
const COMMON = new Set(["what", "when", "where", "which", "does", "with", "your", "that", "this", "from", "have", "best"]);
// Anything between words: matches the " " in "cheap crm", rejects "crm".
const WORD_GAP = /[^\p{L}\p{N}]+/u;

export function usefulness(
  sections: Section[],
  pack: ResearchPack,
  opts: { entities?: string[]; draftScore?: number | null; gain?: number | null; repaired?: number; cut?: number; faqSchema?: boolean; proof?: "Ship" | "Hold" | null } = {},
): Usefulness {
  const text = plain(sections.map((s) => [s.h2, ...s.blocks.map(blockText)].join("\n")).join("\n")).toLowerCase();
  const words = text.split(/\s+/).filter(Boolean).length;
  const answered = pack.questions.filter((q) => {
    const want = q.question.toLowerCase().split(WORD_GAP).filter((w) => w.length > QUESTION_WORD && !COMMON.has(w));
    return want.length > 0 && want.filter((w) => text.includes(w)).length / want.length >= ANSWERED;
  }).length;
  const entities = opts.entities ?? [];
  const sources = new Set(pack.pages.map((p) => urlKey(p.url)));
  const raw = sections.map((s) => s.blocks.map(blockText).join("\n")).join("\n");
  const cites = [...raw.matchAll(/\]\(([^)\s]+)\)/g)].filter((m) => sources.has(urlKey(m[1]))).length;
  return {
    questions: pack.questions.length,
    answered,
    entities: entities.length,
    entitiesUsed: entities.filter((e) => e.trim() && text.includes(e.toLowerCase())).length,
    citesPer1k: words ? Math.round((cites / words) * PER_K * 10) / 10 : 0,
    draftScore: opts.draftScore ?? null,
    gain: opts.gain ?? null,
    repaired: opts.repaired ?? 0,
    cut: opts.cut ?? 0,
    faqSchema: opts.faqSchema ?? false,
    proof: opts.proof ?? null,
  };
}

/** Totals across topics, for the run's summary. */
export function sumUsefulness(list: Usefulness[]) {
  const avg = (f: (u: Usefulness) => number | null) => {
    const vals = list.map(f).filter((v): v is number => v !== null);
    return vals.length ? Math.round((vals.reduce((a, v) => a + v, 0) / vals.length) * 10) / 10 : null;
  };
  const total = (f: (u: Usefulness) => number) => list.reduce((a, u) => a + f(u), 0);
  return {
    questionsAnswered: total((u) => u.questions) ? Math.round((total((u) => u.answered) / total((u) => u.questions)) * 100) : null,
    entitiesUsed: total((u) => u.entities) ? Math.round((total((u) => u.entitiesUsed) / total((u) => u.entities)) * 100) : null,
    citesPer1k: avg((u) => u.citesPer1k),
    draftScoreAvg: avg((u) => u.draftScore),
    gainAvg: avg((u) => u.gain),
    repaired: total((u) => u.repaired),
    cut: total((u) => u.cut),
    faqSchema: total((u) => (u.faqSchema ? 1 : 0)),
    ship: total((u) => (u.proof === "Ship" ? 1 : 0)),
    hold: total((u) => (u.proof === "Hold" ? 1 : 0)),
    articles: list.length,
  };
}
