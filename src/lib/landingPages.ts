// Landing pages: the 50 real ones Zippie and the writer study (landingPagesData.ts), which of them fit a keyword, and
// what the writer is told when a piece is a landing page. A piece is one when its calendar_items.extra.format is
// "landing"; it's then written as a page that sells, and WordPress gets it as a page (wpSync.ts). Pure.

import { LANDING_KINDS, LANDING_PAGES, type LandingKind, type LandingPage } from "./landingPagesData.ts";

export { LANDING_KINDS, LANDING_PAGES, type LandingKind, type LandingPage };

/** True when a Content plan piece is a landing page. */
export const isLanding = (piece: { extra?: unknown } | null | undefined) => (piece?.extra as { format?: unknown } | null | undefined)?.format === "landing";

// The first match wins, so "quickbooks alternative for contractors" is an alternative page.
const KINDS: [LandingKind, RegExp][] = [
  ["comparison", /\b(vs\.?|versus|compared to|comparison)\b/],
  ["alternative", /\b(alternatives?|competitors?|replacement|switch from)\b/],
  ["template", /\b(templates?|generators?|calculators?|checklists?|makers?|examples?|free tools?)\b/],
  ["local", /\b(near me|in [a-z .]+, ?[a-z]{2})$/],
  ["service", /\b(services?|agency|agencies|company|companies|consultants?|consulting|lawyers?|attorneys?|firm|contractors? near|repair|installation|bookkeeping|cleaning)\b/],
  ["industry", /\b(for|software for) (restaurants?|dentists?|dental|lawyers?|law firms?|contractors?|real estate|realtors?|schools?|gyms?|salons?|clinics?|hospitals?|manufacturers?|retail(ers)?|ecommerce|construction|hotels?|agencies)\b/],
  ["use-case", /\bfor\b/],
  ["feature", /\b(automatic|automated|integrations?|reminders?|tracking|scanner|scheduling|dashboard)\b/],
  ["store", /\b(buy|shop|price|cheap|wholesale|bags?|shoes|desks?|chairs?|sheets|laptops?|shirts?)\b/],
];
/** The kind of landing page a keyword asks for. "invoicing software" and anything unclear is a product page. */
export const landingKind = (keyword: string): LandingKind => KINDS.find(([, re]) => re.test(keyword.toLowerCase()))?.[0] ?? "product";

// Where to look next when a kind has fewer than asked for.
const NEAR: Record<LandingKind, LandingKind[]> = {
  product: ["use-case", "industry"], feature: ["product"], industry: ["use-case", "product"], "use-case": ["industry", "product"], comparison: ["alternative"],
  alternative: ["comparison"], service: ["local"], local: ["service"], store: ["product"], template: ["feature"],
};
const SHOWN = 6;

/** The sample pages closest to a keyword: its own kind first. */
export function landingFor(keyword: string, n = SHOWN): LandingPage[] {
  const kind = landingKind(keyword);
  return [kind, ...NEAR[kind]].flatMap((k) => LANDING_PAGES.filter((p) => p.kind === k)).slice(0, n);
}

/** One page as it's read. */
export const pageText = (p: LandingPage) =>
  [
    `### ${p.company}: ${p.h1}`,
    `${p.url} (answers "${p.search}")`,
    `Top: ${p.opening} Buttons: ${p.cta.join(", ") || "none"}.`,
    `Sections: ${p.sections.map((s, i) => `${i + 1}. ${s}`).join(" ")}`,
    `Proof: ${p.proof.join("; ") || "none"}. ${p.faq ? `FAQ with ${p.faq} questions` : "No FAQ"}. ${p.price ? "Shows a price" : "No price"}. About ${p.words} words.`,
    `Worth borrowing: ${p.borrow}`,
  ].join("\n");

/** The sample pages for a keyword, as the writer reads them before it plans one. */
export const landingText = (keyword: string, n = SHOWN) =>
  `<landing_pages>
Real landing pages for searches like this one. Learn how they're built: what comes first, what each section is for, the proof they show and where they ask for the click. Take no sentences, facts, numbers or names from them.

${landingFor(keyword, n).map(pageText).join("\n\n")}
</landing_pages>`;

const LANDING_WORDS = "700 to 1,500";

/** Goes above the plan's list of fields. */
export const LANDING_PLAN = `This piece is a landing page, so read "article" below as "landing page". The reader is close to buying and wants to know if this is for them, what they get, what it costs and what to do next.
- h1 and titles name what the reader searched for and what they get. The opening says who it's for and has the call to action.
- outline: 5 to 9 short sections that each answer one thing a buyer needs before saying yes, in the order the landing pages above use. Cover the problem in the reader's words, what they get, how it works in steps, proof, price when the facts have it, and what happens after they click. Leave out history, definitions and general advice.
- Proof is only what the brand's own facts say: its customers, reviews, numbers and guarantees. With none, leave the section out and never make one up.
- faqs: 4 to 6 doubts that stop someone from buying, such as price, setup, switching and cancelling, that the facts can answer.
- wordTarget: ${LANDING_WORDS}. cta: one action, the same one all the way down.`;

/** The writing instruction, in place of the article's. */
export const LANDING_WRITE = (brand: string) => `Now write the whole landing page for ${brand}. It sells: talk to the reader as "you", keep the voice of the sample articles, and keep each section to a few short sentences or a short list, so it's easy to skim. Say what the reader gets before how it works. Put the call to action as a link on its own line at the end of the opening, once in the middle and once at the end, with the same words each time.`;

/** The whole library as skill files, split so each stays under a file's limit. */
export function landingFiles(): Record<string, string> {
  const file = (kinds: readonly LandingKind[]) => `# Landing pages to learn from\n\nTheir H1s and button labels are their own words. Everything else describes what each part does.\n\n${kinds.map((k) => `## ${k}\n\n${LANDING_PAGES.filter((p) => p.kind === k).map(pageText).join("\n\n")}`).join("\n\n")}\n`;
  return { "landing-pages-1.md": file(LANDING_KINDS.slice(0, 5)), "landing-pages-2.md": file(LANDING_KINDS.slice(5)) };
}
