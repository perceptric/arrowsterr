import "server-only";
import { cached, DAY } from "./cache";
import { competitors, domainHistory, domainOverview, rankedFor, relevantPages, targetLabel, type Market, type Spend, type Target } from "./keywords";
import { MARKETS, pageRows, pagesOf, PAGES_MAX, type DomainReport } from "./research";

const SAVED_DAYS = 30;
const SAVED_FOR = SAVED_DAYS * DAY;
const KEYWORD_PAGES = 100; // the most pages kept when they come from the loaded keywords

/** Every page of a whole domain or subdomain that ranks, saved for 30 days. Null for a folder or a page, or when the call fails. */
async function allPages(target: Target, key: string, m: Market, spend: Spend) {
  if (target.scope !== "domain" && target.scope !== "subdomain") return null;
  try {
    const { data } = await cached(key, SAVED_FOR, () => relevantPages(target.host, m, spend, PAGES_MAX));
    return data;
  } catch {
    return null;
  }
}

/**
 * One site, subdomain, folder or page on Google: its size, every month on record, top keywords and pages, and its competitors.
 * Every piece is cached for 30 days and shared, so Domain Research and its PDF read the same saved results.
 * more asks for 500 keywords instead of 100, cached separately.
 * A domain or subdomain lists every page that ranks with all its keywords; a folder or a page lists the pages its loaded keywords rank on.
 */
export async function domainReport(target: Target, country: string, more: boolean, spend: Spend): Promise<DomainReport> {
  const domain = targetLabel(target);
  const m = MARKETS[country] ?? MARKETS["United States"];
  const key = (part: string) => `dom:${target.scope}:${part}:${m.location}:${m.language}:${domain}`;
  const whole = target.scope === "domain";
  const [ranked, overview, rivals, history, all] = await Promise.all([
    cached(key(more ? "kw500" : "kw"), SAVED_FOR, () => rankedFor(target, m, spend, more ? 500 : 100)).then((r) => r.data),
    // A subdomain, folder or page gets its size from the ranked keywords call.
    whole ? cached(key("ov"), SAVED_FOR, () => domainOverview(target.host, m, spend)).then((r) => r.data).catch(() => null) : null,
    cached(`dom:comp:${m.location}:${m.language}:${target.host}`, SAVED_FOR, () => competitors(target.host, m, spend, 10)).then((r) => r.data).catch(() => []),
    // A missing history shouldn't sink the whole report.
    whole ? cached(key("months"), SAVED_FOR, () => domainHistory(target.host, m, spend)).then((r) => r.data).catch(() => []) : [],
    allPages(target, key("pages"), m, spend),
  ]);
  const keywords = ranked.keywords;
  const pages = all?.length ? { pages: pageRows(all, keywords), pagesFrom: "all" as const } : { pages: pagesOf(keywords).slice(0, KEYWORD_PAGES), pagesFrom: "keywords" as const };
  return {
    domain,
    scope: target.scope,
    country,
    overview: overview ?? ranked.overview,
    keywords,
    more,
    ...pages,
    competitors: rivals,
    history,
    cost: Math.round(spend.total * 10000) / 10000,
    cached: spend.total === 0,
  };
}
