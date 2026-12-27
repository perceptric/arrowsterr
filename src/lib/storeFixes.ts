// What to fix on a store, most missed answers first (docs/store-skills-plan.md, section 5). Pure, no network and no AI:
// it counts what the catalog sync read and what AI Shopping's daily checks already found.

import type { ProductFacts } from "./shopCatalog.ts";
import { changed, MIN_RUNS, rate, type DailyRow } from "./shopNumbers.ts";

export type FixProduct = { id: string; title: string; url: string | null; type: string | null; in_stock: boolean | null; facts: ProductFacts | null };
export type FixPrompt = { id: string; prompt: string; category: string | null };
export type FixRow = { id: string; title: string; url: string | null; problems: string[]; questions: string[]; answers: number; shown: number; missed: number };

/** Fewer words than this doesn't leave room for what a product is, who it's for and what's in it. */
export const SHORT = 80;

const s = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const words = (t: string | null) => (t ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2).map((w) => w.replace(/s$/, ""));

/** Is a question's category about this product type? "Running shoes" fits "Shoes > Running Shoes". */
export function fits(category: string | null, type: string | null): boolean {
  const c = words(category);
  const t = words(type);
  if (!c.length || !t.length) return false;
  return c.every((w) => t.includes(w)) || t.every((w) => c.includes(w));
}

/** What's wrong with one product, from what its source says. A part the source doesn't say is never called missing. */
export function problemsOf(p: FixProduct, flags: Record<string, number> = {}): string[] {
  const f = p.facts;
  const out: string[] = [];
  if (f) {
    if (f.words === 0) out.push("No description");
    else if (f.words < SHORT) out.push(`Short description (${s(f.words, "word")})`);
    if (f.faqs !== null && f.faqs < 2) out.push("No FAQ");
    if (f.no_barcode) out.push(`${s(f.no_barcode, "variant")} without a barcode`);
    if (f.pictures === 0) out.push("No pictures");
    if (f.no_alt) out.push(`${s(f.no_alt, "picture")} without a description`);
    if (f.seo_description === false) out.push("No SEO description");
    if (!p.type) out.push("No product type");
  }
  if (flags.own_price) out.push(`AI showed the wrong price for your own store ${s(flags.own_price, "time")}`);
  if (flags.out_of_stock) out.push(`AI showed it while it was out of stock ${s(flags.out_of_stock, "time")}`);
  return out;
}

/**
 * Every product with something to fix. Missed answers are the ones that showed products for this product's questions,
 * but not this product: the questions it was shown for, plus those about its product type.
 */
export function rankFixes(products: FixProduct[], prompts: FixPrompt[], rows: DailyRow[], flags: Map<string, Record<string, number>>): { rows: FixRow[]; ranked: boolean; fine: number; unread: number } {
  const answers = new Map<string, number>();
  const shown = new Map<string, Map<string, number>>();
  for (const r of rows) {
    answers.set(r.prompt_id, (answers.get(r.prompt_id) ?? 0) + r.card_runs);
    for (const [id, e] of Object.entries(r.stats.products)) {
      const m = shown.get(id) ?? new Map<string, number>();
      m.set(r.prompt_id, (m.get(r.prompt_id) ?? 0) + e.runs);
      shown.set(id, m);
    }
  }
  const all = products.map((p) => {
    const mine = shown.get(p.id);
    const asked = prompts.filter((q) => mine?.has(q.id) || fits(q.category, p.type));
    const total = asked.reduce((n, q) => n + (answers.get(q.id) ?? 0), 0);
    const hit = asked.reduce((n, q) => n + (mine?.get(q.id) ?? 0), 0);
    return { id: p.id, title: p.title, url: p.url, problems: problemsOf(p, flags.get(p.id)), questions: asked.map((q) => q.prompt), answers: total, shown: hit, missed: Math.max(0, total - hit) };
  });
  const bad = all.filter((r) => r.problems.length);
  // With hardly any answers read, "missed" says nothing yet, so the number of problems decides.
  const ranked = bad.some((r) => r.answers >= MIN_RUNS);
  bad.sort((a, b) => (ranked ? b.missed - a.missed : 0) || b.problems.length - a.problems.length || a.title.localeCompare(b.title));
  return { rows: bad, ranked, fine: all.length - bad.length, unread: products.filter((p) => !p.facts).length };
}

const pct = (x: number | undefined) => (x === undefined ? null : Math.round(x * 1000) / 10);

/** A product's share of its questions' answers in the days before a fix and since. The day of the fix counts on neither side. */
export function sinceFix(productId: string, day: string, promptIds: string[], rows: DailyRow[]) {
  const side = (list: DailyRow[]) => {
    const mine = list.filter((r) => promptIds.includes(r.prompt_id));
    return { n: mine.reduce((n, r) => n + r.card_runs, 0), k: mine.reduce((n, r) => n + (r.stats.products[productId]?.runs ?? 0), 0) };
  };
  const a = side(rows.filter((r) => r.day < day));
  const b = side(rows.filter((r) => r.day > day));
  const c = changed(a.k, a.n, b.k, b.n);
  return {
    answers_before: a.n,
    answers_since: b.n,
    share_before_pct: pct(rate(a.k, a.n)?.p),
    share_since_pct: pct(rate(b.k, b.n)?.p),
    verdict: a.n < 30 || b.n < 30 ? "Too few answers to say yet" : !c.real ? "No clear change" : c.z > 0 ? "Shown more since the fix" : "Shown less since the fix",
  };
}
