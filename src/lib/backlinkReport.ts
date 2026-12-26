import "server-only";
import { cached, DAY } from "./cache";
import { call } from "./dataforseo";
import { parseTarget, type Spend } from "./keywords";
import { bareHost, hostOf } from "./rankChecks";
import { BACKLINK_ROWS, type Share, type AnchorRow, type BacklinkMonth, type BacklinkReport, type BacklinkRow, type ReferringDomain } from "./backlinks";

const SAVED_DAYS = 30;
const SAVED_FOR = SAVED_DAYS * DAY;
const MAX_SPAM = 60; // links from pages scoring higher are left out of the lists
const RANK_DIVISOR = 10; // DataForSEO ranks run 0 to 1000; the app shows 0 to 100
const DFS_OK = 20000;
const SHARES = 5; // rows kept in each breakdown
const TEXT_MAX = 200; // longest anchor or title kept
const DATE_LEN = 10; // "2026-12-19"
const MONTH_LEN = 7; // "2026-12"
const COST_PLACES = 10000; // cost rounded to 4 decimal places

const rank100 = (n: unknown) => (typeof n === "number" ? Math.round(n / RANK_DIVISOR) : null);
const day = (s: unknown) => (typeof s === "string" && s ? s.slice(0, DATE_LEN) : null);
const num = (n: unknown) => (typeof n === "number" ? n : 0);
// Runs of whitespace, to fold into one space. Matches "a \n b" (the " \n "); rejects "ab". https://regex101.com/?regex=%5Cs%2B&testString=a%20%0A%20b
const SPACES = /\s+/g;
const clean = (s: unknown) => String(s ?? "").replace(SPACES, " ").trim().slice(0, TEXT_MAX);
// A full web link. Matches "https://acme.com/blog"; rejects "acme.com". https://regex101.com/?regex=%5Ehttps%3F%3A%5C%2F%5C%2F&testString=https%3A%2F%2Facme.com%2Fblog
const FULL_LINK = /^https?:\/\//;

type Raw = Record<string, unknown>;

async function task(path: string, body: Raw, spend: Spend): Promise<Raw> {
  const tasks = await call(path, [body]);
  spend.add(tasks);
  const [t] = tasks;
  if (t?.status_code !== DFS_OK) throw new Error(`DataForSEO: ${t?.status_message ?? "no result"}`);
  return t.result?.[0] ?? {};
}

/** The largest counts in a breakdown, as rows. Blank names (unknown) are left out. */
const shares = (o: unknown): Share[] =>
  Object.entries((o ?? {}) as Record<string, unknown>)
    .filter((e): e is [string, number] => Boolean(e[0]) && e[0] !== "unknown" && typeof e[1] === "number" && e[1] > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, SHARES)
    .map(([name, count]) => ({ name, count }));

const items = (r: Raw) => (Array.isArray(r.items) ? (r.items as Raw[]) : []);
const spamOf = (n: unknown) => (typeof n === "number" ? n : null);

function toReferring(x: Raw): ReferringDomain {
  return { domain: bareHost(String(x.domain ?? "")), rank: rank100(x.rank), backlinks: num(x.backlinks), firstSeen: day(x.first_seen), spam: spamOf(x.backlinks_spam_score) };
}

function toLink(x: Raw): BacklinkRow {
  const from = String(x.url_from ?? "");
  return {
    from,
    domain: bareHost(String(x.domain_from ?? hostOf(from))),
    title: typeof x.page_from_title === "string" ? clean(x.page_from_title) : null,
    to: typeof x.url_to === "string" ? x.url_to : null,
    anchor: clean(x.anchor),
    follow: x.dofollow !== false,
    type: String(x.item_type ?? "anchor"),
    firstSeen: day(x.first_seen),
    rank: rank100(x.domain_from_rank),
  };
}

function toAnchor(x: Raw): AnchorRow {
  return { anchor: clean(x.anchor), domains: num(x.referring_domains), backlinks: num(x.backlinks), firstSeen: day(x.first_seen) };
}

function toMonth(x: Raw): BacklinkMonth {
  return { month: String(x.date ?? "").slice(0, MONTH_LEN), backlinks: num(x.backlinks), domains: num(x.referring_domains), newDomains: num(x.new_referring_domains), lostDomains: num(x.lost_referring_domains) };
}

/** The first day of the month a year ago, as DataForSEO wants it. */
function yearAgo(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), 1)).toISOString().slice(0, DATE_LEN);
}

/** A site's last 12 months. Pages have none, and a missing history shouldn't sink the report. */
async function historyOf(target: string, page: boolean, spend: Spend): Promise<BacklinkMonth[]> {
  if (page) return [];
  try {
    const { data } = await cached(`bl:hist:${target}`, SAVED_FOR, async () => {
      const r = await task("backlinks/history/live", { target, date_from: yearAgo() }, spend);
      return items(r).map(toMonth).filter((m) => m.month).sort((a, b) => a.month.localeCompare(b.month));
    });
    return data;
  } catch {
    return [];
  }
}

/** A typed site or page as a target: "acme.com" for the whole site, "https://acme.com/blog/post" for one page. */
export function backlinkTarget(input: string): string | null {
  // "url" needs a path, so a bare site is read as its host.
  const t = parseTarget(input, "url") ?? parseTarget(input, "subdomain");
  if (!t) return null;
  // A leading "www.". Matches "www.acme.com"; rejects "acme.com". https://regex101.com/?regex=%5Ewww%5C.&testString=www.acme.com
  const host = t.host.replace(/^www\./, "");
  return t.path ? `https://${t.host}${t.path}` : host;
}

/**
 * Who links to a whole site (target is a bare domain, subdomains included) or one page (target is a full link).
 * Each piece is saved for 30 days and shared, so the same target again is free.
 */
export async function backlinkReport(target: string, spend: Spend): Promise<BacklinkReport> {
  const page = FULL_LINK.test(target);
  const base = { target, backlinks_status_type: "live", ...(page ? {} : { include_subdomains: true }) };
  const save = async <T,>(part: string, load: () => Promise<T>) => (await cached(`bl:${part}:${target}`, SAVED_FOR, load)).data;
  const list = async (path: string, body: Raw) => items(await task(path, { ...base, limit: BACKLINK_ROWS, ...body }, spend));

  const [s, history, referring, links, anchors] = await Promise.all([
    save("sum", () => task("backlinks/summary/live", base, spend)),
    historyOf(target, page, spend),
    save("rd", async () => (await list("backlinks/referring_domains/live", { order_by: ["rank,desc"], filters: ["backlinks_spam_score", "<", MAX_SPAM] })).map(toReferring)),
    save("bl", async () =>
      (await list("backlinks/backlinks/live", { mode: "one_per_domain", order_by: ["domain_from_rank,desc"], filters: ["backlink_spam_score", "<", MAX_SPAM] })).filter((x) => x.url_from).map(toLink),
    ),
    save("anc", async () => (await list("backlinks/anchors/live", { order_by: ["referring_domains,desc"] })).map(toAnchor).filter((a) => a.anchor)),
  ]);

  const domains = num(s.referring_domains);
  return {
    target,
    scope: page ? "page" : "domain",
    rank: rank100(s.rank),
    backlinks: num(s.backlinks),
    domains,
    followedDomains: Math.max(0, domains - num(s.referring_domains_nofollow)),
    followedLinks: Math.max(0, num(s.backlinks) - num((s.referring_links_attributes as Raw | undefined)?.nofollow)),
    broken: num(s.broken_backlinks),
    sources: shares(s.referring_links_platform_types),
    countries: shares(s.referring_links_countries).filter((c) => c.name.length === 2 && c.name !== "WW"),
    spam: spamOf(s.backlinks_spam_score),
    firstSeen: day(s.first_seen),
    history,
    referring,
    links,
    anchors,
    cost: Math.round(spend.total * COST_PLACES) / COST_PLACES,
    cached: spend.total === 0,
  };
}
