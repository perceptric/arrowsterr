// The Visitors page's visits, accounts, scores and journeys (docs/visitors.md), worked out in the browser from the
// brand's site_visits rows. Pure, so tests/visitors.test.ts covers it. The same model as Claritia's Visitors: a B2B
// buyer is a company, so visits from one company add up to one account with a score out of 100 and a stage. Nothing
// here guesses a name: a person comes only from their own form fill on the site.

import { SOURCES, type Source } from "./visits.ts";

const DAY = 86_400_000;

export type Visit = {
  id: string;
  /** When the visit started, ms since the epoch. */
  at: number;
  /** The last page view, ms since the epoch. */
  last: number;
  company: { name: string; domain: string } | null;
  country: string;
  city: string;
  source: Source;
  /** The site the visitor came from, like google.com; empty for none. */
  referrer: string;
  pages: { path: string; at: number }[];
  /** Seconds the page was in front. */
  active: number;
  /** Set once the visitor fills in a form on the site with their email. */
  person: { name: string; email: string; page: string; at: number } | null;
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === "string" ? v : "");
const time = (v: unknown) => {
  const t = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(t) ? t : 0;
};

/** A person's name as shown: their name, else the part of their email before the @. */
export const personName = (name: string, email: string) => name.trim() || email.split("@")[0] || "Someone";

/** How many drawn avatars ship in public/avatars (the CC0 Notionists set). */
export const AVATARS = 24;

/** A person's drawn avatar, picked from their email, so the same person always gets the same face. Nothing is fetched
 * from anywhere else, and the picture says nothing about the real person. */
export function avatarOf(email: string): string {
  let h = 2166136261;
  for (const c of email.trim().toLowerCase()) {
    h ^= c.codePointAt(0)!;
    h = Math.imul(h, 16777619);
  }
  return `/avatars/notionists-${((h >>> 0) % AVATARS) + 1}.svg`;
}

/** site_visits rows as visits, newest first. Rows that aren't visits are left out. */
export function visitsFrom(rows: unknown): Visit[] {
  if (!Array.isArray(rows)) return [];
  const out: Visit[] = [];
  for (const raw of rows) {
    const r = obj(raw);
    const id = str(r.id);
    const at = time(r.first_seen);
    if (!id || !at) continue;
    const pages = (Array.isArray(r.pages) ? r.pages : [])
      .map(obj)
      .filter((p) => typeof p.p === "string" && Number.isFinite(Number(p.t)))
      .map((p) => ({ path: str(p.p), at: Number(p.t) }));
    const email = str(r.person_email);
    const domain = str(r.company_domain);
    out.push({
      id,
      at,
      last: time(r.last_seen) || at,
      company: domain ? { domain, name: str(r.company_name) || domain } : null,
      country: str(r.country),
      city: str(r.city),
      source: SOURCES.find((s) => s === r.source) ?? "Direct",
      referrer: str(r.referrer),
      pages: pages.length ? pages : [{ path: "/", at }],
      active: Math.round((Number(r.active_ms) || 0) / 1000),
      person: email ? { name: personName(str(r.person_name), email), email, page: str(r.form_page) || "/", at: time(r.filled_at) || at } : null,
    });
  }
  return out.sort((a, b) => b.last - a.last);
}

// ─────────────── pages and words ───────────────

const PRICING = /^\/(pricing|plans)(\/|$)/;
const DEMO = /^\/(demo|book-a-demo|request-a-demo|get-a-demo|contact-sales)(\/|$)/;
const COMPARE = /^\/(compare|vs|alternatives?)(\/|$)|-vs-/;
/** Pages that say a visitor is weighing a purchase: the ones a follow-up should start from. */
export const isIntent = (path: string) => PRICING.test(path) || DEMO.test(path) || COMPARE.test(path);
/** A form on one of these pages is someone asking to talk. */
const ASKS = /demo|contact|sales|quote|trial|book|talk/;

/** A page's address as words: "/" is Home, "/docs/getting-started" is "Docs / Getting started". */
export function pageName(path: string): string {
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) return "Home";
  return parts.map((x) => (x.charAt(0).toUpperCase() + x.slice(1).replace(/-/g, " ")).replace(/\bAi\b/g, "AI")).join(" / ");
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function duration(s: number): string {
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m}m ${String(s % 60).padStart(2, "0")}s` : `${m}m`;
}

const SITE_NAMES: Record<string, string> = {
  chatgpt: "ChatGPT", openai: "ChatGPT", perplexity: "Perplexity", claude: "Claude", gemini: "Gemini", copilot: "Copilot", google: "Google", bing: "Bing",
  duckduckgo: "DuckDuckGo", linkedin: "LinkedIn", lnkd: "LinkedIn", reddit: "Reddit", youtube: "YouTube", facebook: "Facebook", instagram: "Instagram", x: "X", t: "X", twitter: "X",
};

/** A referring site as people say it: 'chatgpt.com' is ChatGPT, 'news.ycombinator.com' stays as it is. */
export function siteName(host: string): string {
  const h = host.replace(/^www\./, "");
  const parts = h.split(".");
  const brand = (h.startsWith("gemini.") ? "gemini" : parts.length > 2 && parts[0].length <= 4 ? parts[1] : parts[0]) ?? "";
  return SITE_NAMES[brand] ?? h;
}

/** Where a visit came from, as a short name: "ChatGPT", "Google", "Direct". */
export const sourceName = (v: Pick<Visit, "source" | "referrer">): string => (v.source === "Direct" || !v.referrer ? v.source : siteName(v.referrer));

/** Where the visit came from, as words: "a Google search", "ChatGPT", "LinkedIn". */
export function cameFrom(v: Pick<Visit, "source" | "referrer">): string {
  const host = v.referrer.replace(/^www\./, "");
  const name = host ? siteName(host) : "";
  if (v.source === "Search") return name ? `a ${name} search` : "a search";
  if (v.source === "AI") return name || "an AI answer";
  if (v.source === "LinkedIn") return "LinkedIn";
  if (v.source === "Email") return "an email";
  if (v.source === "Ads") return "an ad";
  return host;
}

/** The form a person filled, as words: "the form on Pricing". */
export const formName = (page: string) => `the form on ${pageName(page)}`;

/** The visit in one line: "Came from ChatGPT, read 3 pages over 2m 03s, then filled the form on Demo." */
export function storyOf(v: Visit): string {
  const from = v.source === "Direct" || !cameFrom(v) ? "Came straight to the site" : `Came from ${cameFrom(v)}`;
  const read = `read ${plural(v.pages.length, "page")}${v.active ? ` over ${duration(v.active)}` : ""}`;
  return `${from}, ${read}${v.person ? `, then filled ${formName(v.person.page)}` : ""}.`;
}

/** Other visits from the same person (by email) or the same company, newest first, at most `max`. */
export function relatedVisits(v: Visit, all: Visit[], max = 5): Visit[] {
  return all
    .filter((x) => x.id !== v.id && ((v.company && x.company?.domain === v.company.domain) || (v.person && x.person?.email === v.person.email)))
    .sort((a, b) => b.at - a.at)
    .slice(0, max);
}

// ─────────────── touches and the score ───────────────

export type Touch = {
  id: string;
  at: number;
  /** A visit to the site, or a form fill. */
  kind: "visit" | "form";
  /** The person, when they gave their email; null for an unnamed visitor. */
  who: string | null;
  source?: Source;
  referrer?: string;
  pages?: string[];
  /** For a form: the page it was on. */
  page?: string;
  /** The visit this touch came from, so its row can open. */
  visitId: string;
};

export type Rule = "demoForm" | "form" | "demo" | "pricing" | "people" | "compare" | "return" | "ai" | "read";
export type Reason = { rule: Rule; label: string; count: number; points: number };
export type Stage = "Ready to buy" | "Engaged" | "Aware";
export type Milestone = { at: number; label: "First visit" | "Became known" | "Engaged" | "Ready to buy" };

/** Points for each thing an account does. A touch counts in full on its day and half as much every 14 days after. */
export const POINTS: Record<Rule, { points: number; label: string }> = {
  demoForm: { points: 30, label: "Asked for a demo" },
  form: { points: 20, label: "Filled a form" },
  demo: { points: 15, label: "Saw the demo page" },
  pricing: { points: 12, label: "Saw pricing" },
  people: { points: 10, label: "Another person from the team" },
  compare: { points: 8, label: "Compared you with another tool" },
  return: { points: 6, label: "Came back on another day" },
  ai: { points: 3, label: "Found you through AI" },
  read: { points: 1, label: "Read other pages" },
};
export const HALF_LIFE_DAYS = 14;
export const READY = 60;
export const ENGAGED = 30;
/** Other pages count for at most this many points, so a long read doesn't look like buying. */
const READ_CAP = 10;

const decay = (at: number, now: number) => Math.pow(0.5, Math.max(0, now - at) / DAY / HALF_LIFE_DAYS);
const saw = (re: RegExp) => (t: Touch) => (t.pages ?? []).some((p) => re.test(p));

/** The score at `now` from the touches up to then, with each rule's share. Reasons add up to the score unless capped. */
export function scoreOf(touches: Touch[], now: number) {
  const seen = touches.filter((t) => t.at <= now).sort((a, b) => a.at - b.at);
  const raw = new Map<Rule, { count: number; points: number }>();
  const add = (rule: Rule, at: number, times = 1) => {
    const r = raw.get(rule) ?? { count: 0, points: 0 };
    r.count += times;
    r.points += POINTS[rule].points * times * decay(at, now);
    raw.set(rule, r);
  };
  const days = new Set<number>();
  const named = new Set<string>();
  let read = 0;
  for (const t of seen) {
    if (t.kind === "visit") {
      const day = Math.floor(t.at / DAY);
      if (days.size && !days.has(day)) add("return", t.at);
      days.add(day);
      if (saw(DEMO)(t)) add("demo", t.at);
      if (saw(PRICING)(t)) add("pricing", t.at);
      if (saw(COMPARE)(t)) add("compare", t.at);
      if (t.source === "AI") add("ai", t.at);
      const other = (t.pages ?? []).filter((p) => !isIntent(p)).length;
      const room = Math.min(other, READ_CAP - read);
      if (room > 0) {
        add("read", t.at, room);
        read += room;
      }
    } else {
      add(ASKS.test(t.page ?? "") ? "demoForm" : "form", t.at);
    }
    if (t.who && !named.has(t.who)) {
      if (named.size) add("people", t.at);
      named.add(t.who);
    }
  }
  const reasons: Reason[] = [...raw]
    .map(([rule, r]) => ({ rule, label: POINTS[rule].label, count: r.count, points: Math.round(r.points) }))
    .filter((r) => r.points > 0)
    .sort((a, b) => b.points - a.points);
  const total = reasons.reduce((s, r) => s + r.points, 0);
  return { score: Math.min(100, total), reasons, capped: total > 100 };
}

/** Every rule, the ones that scored first (most points first), then the rest in the order of what they're worth. */
export function criteriaOf(reasons: Reason[]): (Reason & { worth: number })[] {
  const met = new Set(reasons.filter((r) => r.points > 0).map((r) => r.rule));
  const scored = reasons.filter((r) => r.points > 0).map((r) => ({ ...r, worth: POINTS[r.rule].points }));
  const rest = (Object.keys(POINTS) as Rule[])
    .filter((rule) => !met.has(rule))
    .map((rule) => ({ rule, label: POINTS[rule].label, count: 0, points: 0, worth: POINTS[rule].points }))
    .sort((a, b) => b.worth - a.worth);
  return [...scored.sort((a, b) => b.points - a.points), ...rest];
}

export const stageOf = (score: number): Stage => (score >= READY ? "Ready to buy" : score >= ENGAGED ? "Engaged" : "Aware");

/** Where the account crossed each line, worked out at the moment of each touch. */
export function milestonesOf(touches: Touch[]): Milestone[] {
  const sorted = [...touches].sort((a, b) => a.at - b.at);
  const out: Milestone[] = [];
  if (sorted[0]) out.push({ at: sorted[0].at, label: "First visit" });
  const known = sorted.find((t) => t.kind === "form");
  if (known) out.push({ at: known.at, label: "Became known" });
  let engaged = false;
  let ready = false;
  for (const t of sorted) {
    const s = scoreOf(sorted, t.at).score;
    if (!engaged && s >= ENGAGED) {
      engaged = true;
      out.push({ at: t.at, label: "Engaged" });
    }
    if (!ready && s >= READY) {
      ready = true;
      out.push({ at: t.at, label: "Ready to buy" });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** One visit as touches: the visit, then the form fill if the visitor filled one. */
export function touchesOf(v: Visit): Touch[] {
  const visit: Touch = { id: v.id, at: v.at, kind: "visit", who: v.person?.name ?? null, source: v.source, referrer: v.referrer, pages: v.pages.map((p) => p.path), visitId: v.id };
  if (!v.person) return [visit];
  return [visit, { id: `${v.id}-form`, at: v.person.at, kind: "form", who: v.person.name, page: v.person.page, visitId: v.id }];
}

// ─────────────── accounts ───────────────

export type Account = {
  name: string;
  domain: string;
  city: string;
  country: string;
  touches: Touch[];
  people: { name: string; email: string }[];
  /** Visits by someone who hasn't given their email. */
  unnamed: number;
  visits: number;
  score: number;
  /** The score seven days ago, to show which way it's going. */
  scoreWeekAgo: number;
  reasons: Reason[];
  capped: boolean;
  stage: Stage;
  milestones: Milestone[];
  firstTouch: Touch | null;
  /** The last visit before the first form fill: the touch that turned the account into a lead. */
  leadFrom: Touch | null;
  lastSeen: number;
};

/** Every company that visited as an account, its visits and form fills in one line, highest score first. */
export function buildAccounts(visits: Visit[], now: number): Account[] {
  const by = new Map<string, Visit[]>();
  for (const v of visits) {
    if (!v.company) continue;
    by.set(v.company.domain, [...(by.get(v.company.domain) ?? []), v]);
  }
  return [...by.entries()]
    .map(([domain, list]) => {
      const latest = list.reduce((x, y) => (y.last > x.last ? y : x));
      const touches = list.flatMap(touchesOf).sort((a, b) => a.at - b.at);
      const { score, reasons, capped } = scoreOf(touches, now);
      const people = new Map<string, { name: string; email: string }>();
      for (const v of list) if (v.person && !people.has(v.person.email)) people.set(v.person.email, { name: v.person.name, email: v.person.email });
      const firstForm = touches.find((t) => t.kind === "form");
      const before = firstForm ? touches.filter((t) => t.kind === "visit" && t.at <= firstForm.at) : [];
      return {
        name: latest.company?.name ?? domain,
        domain,
        city: latest.city,
        country: latest.country,
        touches,
        people: [...people.values()],
        unnamed: touches.filter((t) => t.kind === "visit" && !t.who).length,
        visits: touches.filter((t) => t.kind === "visit").length,
        score,
        scoreWeekAgo: scoreOf(touches, now - 7 * DAY).score,
        reasons,
        capped,
        stage: stageOf(score),
        milestones: milestonesOf(touches),
        firstTouch: touches.find((t) => t.kind === "visit") ?? null,
        leadFrom: before.at(-1) ?? null,
        lastSeen: Math.max(...list.map((v) => v.last)),
      };
    })
    .sort((a, b) => b.score - a.score || b.lastSeen - a.lastSeen);
}

// ─────────────── the overview ───────────────

/** The most visits the server sends (src/app/api/visitors/route.ts). At this many, older days may be missing. */
export const VISIT_CAP = 2000;

export type VisitDay = { day: number; visits: number; ai: number };
/** Visits on each of the last `days` days (UTC), oldest first. When the list was cut off, it starts at the first whole day. */
export function visitDays(visits: Pick<Visit, "at" | "source">[], now: number, days = 30): VisitDay[] {
  const today = Math.floor(now / DAY);
  let first = today - days + 1;
  if (visits.length >= VISIT_CAP) first = Math.min(today, Math.max(first, Math.floor(visits.reduce((m, v) => Math.min(m, v.at), now) / DAY) + 1));
  const out = Array.from({ length: today - first + 1 }, (_, i) => ({ day: (first + i) * DAY, visits: 0, ai: 0 }));
  for (const v of visits) {
    const d = out[Math.floor(v.at / DAY) - first];
    if (!d) continue;
    d.visits++;
    if (v.source === "AI") d.ai++;
  }
  return out;
}

/** Visits by country code, most first. Visits with no country are left out. */
export function visitCountries(visits: Pick<Visit, "country">[]): { code: string; visits: number }[] {
  const by = new Map<string, number>();
  for (const v of visits) if (v.country) by.set(v.country.toUpperCase(), (by.get(v.country.toUpperCase()) ?? 0) + 1);
  return [...by].map(([code, n]) => ({ code, visits: n })).sort((a, b) => b.visits - a.visits || a.code.localeCompare(b.code));
}

export type SourceShare = { name: string; source: Source; referrer: string; visits: number };
/** Visits by where they came from, as named on screen, most first. */
export function visitSources(visits: Pick<Visit, "source" | "referrer">[]): SourceShare[] {
  const by = new Map<string, SourceShare>();
  for (const v of visits) {
    const name = sourceName(v);
    const s = by.get(name);
    if (s) s.visits++;
    else by.set(name, { name, source: v.source, referrer: v.referrer, visits: 1 });
  }
  return [...by.values()].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));
}
