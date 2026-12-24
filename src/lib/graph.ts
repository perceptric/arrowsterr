// One knowledge graph per brand (docs/zippie-graph-plan.md): how it's built from what Arrowsterr already saves. Pure, so
// tests can cover it. graphServer.ts reads the data and saves the result; graphQuery.ts answers questions from it.
import { isAnswered, type Chat } from "./chats.ts";
import { ownsDomain } from "./metrics.ts";
import { cleanHost, normName } from "./presence.ts";
import { domainOf, type Source } from "./sources.ts";

export type Kind = "brand" | "competitor" | "product" | "buyer" | "topic" | "prompt" | "source" | "page" | "search" | "piece" | "knowledge" | "automation" | "report" | "connection";
/** One thing the brand's graph knows. `ref` and `ref_id` point at the row with its live numbers. */
export type Thing = { key: string; kind: Kind; name: string; aliases: string[]; url: string | null; ref: string | null; ref_id: string | null; data: Record<string, unknown> };
/** How we know a link is true: a saved id, the same web address, the name, or an AI's guess. */
export type How = "row" | "address" | "name" | "ai";
export type Link = { from_key: string; kind: string; to_key: string; how: How; times: number; seen_first: string | null; seen_last: string | null; data: Record<string, unknown> };

/** How far back AI answers, searches and shopping cards count. */
export const GRAPH_DAYS = 90;
const MAX_SOURCES = 2000;
const MAX_NAMED = 6000;

// ─────────────── counting AI answers ───────────────

/** How often something was seen, by AI, and the first and last day. */
export type Tally = { n: number; first: string; last: string; ai: Record<string, number> };
/** What a brand's AI answers named and cited. Saved with the graph, so a refresh doesn't read every answer again. */
export type Answers = {
  asked: { prompt: string; t: Tally }[];
  named: { prompt: string; name: string; domain: string | null; t: Tally }[];
  cited: { prompt: string; url: string; title: string | null; domain: string; t: Tally }[];
};

type Fold = { asked: Map<string, Answers["asked"][number]>; named: Map<string, Answers["named"][number]>; cited: Map<string, Answers["cited"][number]> };
export const newFold = (): Fold => ({ asked: new Map(), named: new Map(), cited: new Map() });
const promptKey = (p: string) => p.toLowerCase().replace(/\s+/g, " ").trim();

function count(t: Tally, engine: string, day: string) {
  t.n++;
  t.ai[engine] = (t.ai[engine] ?? 0) + 1;
  if (day < t.first) t.first = day;
  if (day > t.last) t.last = day;
}
function bump<T extends { t: Tally }>(map: Map<string, T>, key: string, make: () => Omit<T, "t">, engine: string, day: string) {
  let row = map.get(key);
  if (!row) map.set(key, (row = { ...make(), t: { n: 0, first: day, last: day, ai: {} } } as T));
  count(row.t, engine, day);
}

/** Gemini's redirect links differ in every answer. Only the site its title names is worth keeping (sources.ts). */
const isRedirect = (s: Source) => /(^|\.)vertexaisearch\.cloud\.google\.com$/.test(domainOf(s.url));

/** Add one run's answers to the count. Its chats are already tidied (cleanMentions, cleanSources). */
export function addRun(fold: Fold, at: string, chats: Chat[]) {
  const day = at.slice(0, 10);
  for (const c of chats) {
    if (c.error || !isAnswered(c)) continue;
    const p = promptKey(c.prompt);
    bump(fold.asked, p, () => ({ prompt: p }), c.engine, day);
    for (const b of c.brands) {
      const domain = cleanHost(b.domain) || null;
      bump(fold.named, `${p}\n${b.name.toLowerCase()}\n${domain ?? ""}`, () => ({ prompt: p, name: b.name, domain }), c.engine, day);
    }
    for (const s of c.sources) {
      const url = isRedirect(s) ? `https://${s.domain}` : s.url;
      bump(fold.cited, `${p}\n${addressOf(url)}`, () => ({ prompt: p, url, title: isRedirect(s) ? null : s.title, domain: s.domain }), c.engine, day);
    }
  }
}

const most = <T extends { t: Tally }>(m: Map<string, T>, max: number) => [...m.values()].sort((a, b) => b.t.n - a.t.n).slice(0, max);
/** The count, small enough to save: the pages cited most and the names said most. */
export function foldDone(fold: Fold): Answers {
  const perPage = new Map<string, number>();
  for (const c of fold.cited.values()) perPage.set(addressOf(c.url), (perPage.get(addressOf(c.url)) ?? 0) + c.t.n);
  const top = new Set([...perPage].sort((a, b) => b[1] - a[1]).slice(0, MAX_SOURCES).map(([u]) => u));
  return { asked: [...fold.asked.values()], named: most(fold.named, MAX_NAMED), cited: most(fold.cited, Infinity).filter((c) => top.has(addressOf(c.url))) };
}

// ─────────────── who a name means ───────────────

type Rival = { key: string; name: string; domain: string | null };
const nameKey = (name: string) => normName(name) || name.toLowerCase().trim();

/**
 * Which company each name in the AI answers means. A company is its website, never its name, so two companies called
 * Mercury stay two things, and HubSpot and "HubSpot Inc." are one. A name with no website goes to the competitor the brand
 * listed, or to the site that name nearly always comes with. When it could be more than one, it stays apart and unsure.
 */
export function resolveRivals(named: { name: string; domain: string | null; n: number }[], known: { name: string; domain: string | null }[]) {
  const sites = new Map<string, Map<string, number>>(); // name → its sites, with how often
  const names = new Map<string, Map<string, { name: string; n: number }>>(); // site → its names
  const put = (name: string, domain: string, n: number) => {
    const k = nameKey(name);
    if (!sites.has(k)) sites.set(k, new Map());
    sites.get(k)!.set(domain, (sites.get(k)!.get(domain) ?? 0) + n);
    if (!names.has(domain)) names.set(domain, new Map());
    const was = names.get(domain)!.get(k);
    names.get(domain)!.set(k, { name: was?.name ?? name, n: (was?.n ?? 0) + n });
  };
  const listed = new Map<string, string>();
  for (const c of known) {
    if (!c.domain) continue;
    listed.set(nameKey(c.name), c.domain);
    put(c.name, c.domain, 0);
  }
  for (const m of [...named].sort((a, b) => b.n - a.n)) if (m.domain) put(m.name, m.domain, m.n);

  /** One site can hold several brands (google.com). They're one thing only when the names say so. */
  const onSite = (name: string, domain: string): Rival => {
    const k = nameKey(name);
    const all = [...names.get(domain)!.entries()];
    const main = all.find(([x]) => listed.get(x) === domain) ?? all.sort((a, b) => b[1].n - a[1].n)[0];
    const root = nameKey(domain.split(".")[0]);
    const one = k === main[0] || k === root || k.includes(main[0]) || main[0].includes(k);
    return one ? { key: `competitor:${domain}`, name: main[1].name, domain } : { key: `competitor:${domain}/${k}`, name: names.get(domain)!.get(k)?.name ?? name, domain };
  };

  return (name: string, domain: string | null): Rival & { unsure: boolean } => {
    const k = nameKey(name);
    if (domain) return { ...onSite(name, domain), unsure: false };
    if (listed.has(k)) return { ...onSite(name, listed.get(k)!), unsure: false };
    const seen = [...(sites.get(k) ?? [])].sort((a, b) => b[1] - a[1]);
    const total = seen.reduce((n, [, x]) => n + x, 0);
    if (seen.length && (seen.length === 1 || seen[0][1] >= total * 0.8)) return { ...onSite(name, seen[0][0]), unsure: false };
    return { key: `competitor:name/${k}`, name, domain: null, unsure: seen.length > 1 };
  };
}

// ─────────────── addresses ───────────────

/** A page's address for comparing: no protocol, www, tracking or last slash. */
export function addressOf(url: string): string {
  if (!URL.canParse(url)) return url.toLowerCase();
  const u = new URL(url);
  return `${u.hostname.replace(/^www\./, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`.toLowerCase();
}

/** Keys index two at a time in the database, so a long one is cut and closed with a hash of the whole. */
function short(s: string): string {
  if (s.length <= 160) return s;
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 16777619);
    b = Math.imul(b ^ s.charCodeAt(i), 2654435761);
  }
  return `${s.slice(0, 140)}~${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}
const keyOf = (kind: Kind, id: string) => `${kind}:${short(id)}`;

// ─────────────── the graph ───────────────

export type GraphInput = {
  brand: { id: string; name: string; domain: string; url: string; topics: { name: string; prompts: string[] }[] };
  products: string | null; // what a business with no catalog says it sells
  buyers: string[];
  rivals: { name: string; domain: string | null }[];
  answers: Answers;
  shopPrompts: { id: string; prompt: string }[];
  catalog: { id: string; title: string; aliases: string[]; url: string | null; type: string | null }[];
  cards: { prompt: string; engine: string; product_id: string; n: number; first: string; last: string }[];
  /** From Search Console. page is a path like /blog/x. */
  searches: { query: string; page: string; impressions: number }[];
  titles: { page: string; title: string }[];
  pieces: { id: string; keyword: string; secondary: string[]; title: string | null; action: string | null; prompt: string | null; urls: string[]; updates: string | null }[];
  knowledge: { id: string; name: string; source: string; shared: boolean }[];
  automations: { id: string; name: string; shared: boolean }[];
  reports: { id: string; name: string }[];
  connections: { id: string; name: string; type: string; shared: boolean }[];
};

const plain = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every thing and link for one brand. */
export function buildGraph(x: GraphInput): { things: Thing[]; links: Link[] } {
  const things = new Map<string, Thing>();
  const links = new Map<string, Link>();
  const add = (kind: Kind, id: string, name: string, more: Partial<Omit<Thing, "key" | "kind" | "name">> = {}): string => {
    const key = keyOf(kind, id);
    const was = things.get(key);
    if (!was) things.set(key, { key, kind, name: name.slice(0, 300), aliases: [], url: null, ref: null, ref_id: null, data: {}, ...more });
    else {
      was.url ??= more.url ?? null;
      was.ref ??= more.ref ?? null;
      was.ref_id ??= more.ref_id ?? null;
      Object.assign(was.data, more.data);
    }
    return key;
  };
  const alias = (key: string, name: string) => {
    const t = things.get(key)!;
    if (plain(name) !== plain(t.name) && t.aliases.length < 12 && !t.aliases.some((a) => plain(a) === plain(name))) t.aliases.push(name.slice(0, 200));
  };
  const link = (from: string, kind: string, to: string, how: How, t?: Tally, data: Record<string, unknown> = {}) => {
    if (from === to) return;
    const id = `${from}\n${kind}\n${to}`;
    const was = links.get(id);
    if (!was) links.set(id, { from_key: from, kind, to_key: to, how, times: t?.n ?? 1, seen_first: t?.first ?? null, seen_last: t?.last ?? null, data: t ? { ...data, by_ai: { ...t.ai } } : data });
    else if (t) {
      const ai = (was.data.by_ai ??= {}) as Record<string, number>;
      for (const [e, n] of Object.entries(t.ai)) ai[e] = (ai[e] ?? 0) + n;
      was.times += t.n;
      if (!was.seen_first || t.first < was.seen_first) was.seen_first = t.first;
      if (!was.seen_last || t.last > was.seen_last) was.seen_last = t.last;
    }
  };

  const site = cleanHost(x.brand.domain);
  const brand = add("brand", x.brand.id, x.brand.name, { url: x.brand.url, ref: "brands", ref_id: x.brand.id, data: { domain: site } });
  const pageAt = (url: string) => add("page", addressOf(url), url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), { url });
  const titles = new Map(x.titles.map((t) => [plain(t.page), t.title]));
  const own = (url: string) => {
    const key = pageAt(url);
    const title = titles.get(plain(URL.canParse(url) ? new URL(url).pathname : url));
    if (title) alias(key, title);
    return key;
  };

  // What the brand sells, and to whom.
  const products = new Map<string, string>();
  for (const p of x.catalog) {
    const key = add("product", p.id, p.title, { url: p.url, ref: "shop_catalog", ref_id: p.id, data: p.type ? { type: p.type } : {} });
    for (const a of p.aliases) alias(key, a);
    products.set(p.id, key);
    link(brand, "sells", key, "row");
    if (p.url && ownsDomain(domainOf(p.url), site)) link(own(p.url), "sells", key, "row");
  }
  if (!x.catalog.length && x.products?.trim()) link(brand, "sells", add("product", "all", x.products.trim()), "row");
  for (const b of x.buyers) if (b.trim()) link(brand, "serves", add("buyer", plain(b), b.trim()), "row");

  // The prompts it tracks, by topic.
  const prompts = new Map<string, string>();
  const addPrompt = (text: string, data: Record<string, unknown> = {}, ref_id: string | null = null) => {
    const key = add("prompt", promptKey(text), text.trim(), { ref: "answers", ref_id, data });
    prompts.set(promptKey(text), key);
    return key;
  };
  for (const t of x.brand.topics) {
    if (!t.prompts.length) continue;
    const topic = add("topic", plain(t.name), t.name);
    link(brand, "tracks", topic, "row");
    for (const p of t.prompts) link(topic, "holds", addPrompt(p), "row");
  }
  for (const p of x.shopPrompts) link(brand, "tracks", addPrompt(p.prompt, { shopping: true }, p.id), "row");

  // Who and what the AI answers named. Prompts no longer tracked are left out.
  const isOwn = (d: string | null) => Boolean(d && ownsDomain(d, site));
  const others = x.answers.named.filter((m) => plain(m.name) !== plain(x.brand.name) && !isOwn(m.domain));
  const listed = x.rivals.filter((r) => !isOwn(r.domain));
  const who = resolveRivals(others.map((m) => ({ name: m.name, domain: m.domain, n: m.t.n })), listed);
  const rivalSites = new Map<string, string>();
  const rival = (name: string, domain: string | null) => {
    const r = who(name, domain);
    const key = add("competitor", r.key.slice("competitor:".length), r.name, { url: r.domain ? `https://${r.domain}` : null, data: { ...(r.domain ? { domain: r.domain } : {}), ...(r.unsure ? { unsure: true } : {}) } });
    alias(key, name);
    if (r.domain && !r.key.includes("/")) rivalSites.set(r.domain, key);
    return key;
  };
  for (const r of listed) link(brand, "competes_with", rival(r.name, r.domain), "row");
  for (const a of x.answers.asked) {
    const p = prompts.get(a.prompt);
    if (p) things.get(p)!.data.answers = a.t.n;
  }
  for (const m of x.answers.named) {
    const p = prompts.get(m.prompt);
    if (!p) continue;
    // Your own name is matched by the name alone (extract.ts), so a namesake can be in here.
    if (plain(m.name) === plain(x.brand.name) || isOwn(m.domain)) link(p, "named", brand, "name", m.t);
    else link(p, "named", rival(m.name, m.domain), m.domain ? "address" : "name", m.t);
  }
  for (const c of x.answers.cited) {
    const p = prompts.get(c.prompt);
    if (!p) continue;
    if (isOwn(c.domain)) {
      link(p, "cited", own(c.url), "address", c.t);
      continue;
    }
    const s = add("source", addressOf(c.url), c.title?.trim() || addressOf(c.url), { url: c.url, data: { domain: c.domain } });
    link(p, "cited", s, "address", c.t);
    const owner = [...hostsOf(c.domain)].map((h) => rivalSites.get(h)).find(Boolean);
    if (owner) link(owner, "owns", s, "address");
  }
  for (const c of x.cards) {
    const p = prompts.get(promptKey(c.prompt));
    const to = products.get(c.product_id);
    if (p && to) link(p, "recommended", to, "row", { n: c.n, first: c.first, last: c.last, ai: { [c.engine]: c.n } });
  }

  // What people search on Google, and where they land.
  const search = (q: string) => add("search", plain(q), q.trim(), { ref: "analytics_gsc", ref_id: q });
  for (const s of x.searches) link(search(s.query), "lands_on", own(`https://${site}${s.page.startsWith("/") ? s.page : `/${s.page}`}`), "row", undefined, { shown: s.impressions });

  // The Content plan, from idea to live page.
  for (const p of x.pieces) {
    const key = add("piece", p.id, p.title?.trim() || p.keyword, { ref: "calendar_items", ref_id: p.id });
    alias(key, p.keyword);
    link(key, "targets", search(p.keyword), "row");
    for (const s of p.secondary.slice(0, 10)) if (s.trim()) link(key, "targets", search(s), "row");
    for (const u of p.urls) link(key, "became", own(u), "row");
    if (p.updates) link(key, "updates", own(p.updates), "row");
    const asked = p.prompt && prompts.get(promptKey(p.prompt));
    if (asked) link(key, "answers", asked, "row");
  }

  // What Zippie was taught, and what's set up.
  const shared = (yes: boolean) => (yes ? { shared: true } : {});
  for (const k of x.knowledge) {
    const key = add("knowledge", k.id, k.name, { url: /^https?:/.test(k.source) ? k.source : null, ref: "ask_knowledge", ref_id: k.id, data: shared(k.shared) });
    link(key, "about", brand, "row");
  }
  for (const a of x.automations) link(brand, "runs", add("automation", a.id, a.name || "Untitled automation", { ref: "zippie_tasks", ref_id: a.id, data: shared(a.shared) }), "row");
  for (const r of x.reports) link(brand, "sends", add("report", r.id, r.name || "Email report", { ref: "report_schedules", ref_id: r.id }), "row");
  for (const c of x.connections) link(brand, "uses", add("connection", c.id, c.name, { data: { type: c.type, ...shared(c.shared) } }), "row");

  // Prompts, searches, pieces and Knowledge pages that say a competitor's or product's name.
  const said = new Map<string, string>();
  for (const t of things.values()) {
    if (t.kind !== "competitor" && t.kind !== "product") continue;
    if (t.data.unsure) continue;
    for (const n of [t.name, ...t.aliases].map(plain)) {
      if (n.length < 4 || n.length > 60 || n === plain(x.brand.name)) continue;
      said.set(n, said.has(n) && said.get(n) !== t.key ? "" : t.key);
    }
  }
  if (said.size) {
    // Any of the names as whole words, longest first: matches "Northdesk" in "Northdesk vs Tallo"; rejects "Northdesks".
    // https://regex101.com/?flavor=javascript&regex=%28%3F%3C%21%5B%5Cp%7BL%7D%5Cp%7BN%7D%5D%29%28northdesk%20pro%7Cnorthdesk%29%28%3F%21%5B%5Cp%7BL%7D%5Cp%7BN%7D%5D%29&flags=giu&testString=Northdesk%20vs%20Tallo%0ANorthdesks
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(${[...said.keys()].sort((a, b) => b.length - a.length).map(escape).join("|")})(?![\\p{L}\\p{N}])`, "giu");
    for (const t of [...things.values()]) {
      if (!["prompt", "search", "piece", "knowledge"].includes(t.kind)) continue;
      for (const m of [t.name, ...t.aliases].join(" \n ").matchAll(re)) {
        const to = said.get(plain(m[1]));
        // Empty when two companies share the name: no link is better than a wrong one.
        if (to) link(t.key, "mentions", to, "name");
      }
    }
  }
  return { things: [...things.values()], links: [...links.values()] };
}

/** A host and each site above it: docs.acme.com, acme.com. */
function* hostsOf(host: string) {
  const parts = host.split(".");
  for (let i = 0; i < parts.length - 1; i++) yield parts.slice(i).join(".");
}
