import "server-only";
import { cached, DAY } from "./cache";
import { readingSaved } from "./dataforseo";
import { competitors, domainHistory, domainOverview, rankedFor, relevantPages, targetLabel, type Market, type Spend, type Target } from "./keywords";
import { DOMAIN_DAYS, domainCountry, MARKETS, pageRows, pagesOf, PAGES_MAX, type DomainReport } from "./research";

const SHARED_DAYS = 30; // viewers, shared links and PDFs can't run a lookup, so they still open older saved results
const KEYWORD_PAGES = 100; // the most pages kept when they come from the loaded keywords

/** Every page of a whole domain or subdomain that ranks, or null for a folder or a page, and when the call fails. */
async function allPages(target: Target, key: string, m: Market, spend: Spend, keep: number) {
  if (target.scope !== "domain" && target.scope !== "subdomain") return null;
  try {
    return await cached(key, keep, () => relevantPages(target.host, m, spend, PAGES_MAX));
  } catch {
    return null;
  }
}

/**
 * One site, subdomain, folder or page on Google: its size, every month on record, top keywords and pages, and its competitors.
 * Every piece is saved for 7 days (DOMAIN_DAYS) and shared, so Domain Research and its PDF read the same results.
 * updated is when the oldest piece was read.
 * more asks for 500 keywords instead of 100, cached separately.
 * A domain or subdomain lists every page that ranks with all its keywords; a folder or a page lists the pages its loaded keywords rank on.
 */
export async function domainReport(target: Target, country: string, more: boolean, spend: Spend): Promise<DomainReport> {
  country = domainCountry(country);
  const keep = (readingSaved() ? SHARED_DAYS : DOMAIN_DAYS) * DAY;
  const domain = targetLabel(target);
  const m = MARKETS[country];
  const key = (part: string) => `dom:${target.scope}:${part}:${m.location}:${m.language}:${domain}`;
  const whole = target.scope === "domain";
  const [kw, ov, comp, months, all] = await Promise.all([
    cached(key(more ? "kw500" : "kw"), keep, () => rankedFor(target, m, spend, more ? 500 : 100)),
    // A subdomain, folder or page gets its size from the ranked keywords call.
    whole ? cached(key("ov"), keep, () => domainOverview(target.host, m, spend)).catch(() => null) : null,
    cached(`dom:comp:${m.location}:${m.language}:${target.host}`, keep, () => competitors(target.host, m, spend, 10)).catch(() => null),
    // A missing history shouldn't sink the whole report.
    whole ? cached(key("months"), keep, () => domainHistory(target.host, m, spend)).catch(() => null) : null,
    allPages(target, key("pages"), m, spend, keep),
  ]);
  const ranked = kw.data;
  const keywords = ranked.keywords;
  const updated = Math.min(...[kw, ov, comp, months, all].flatMap((r) => (r ? [r.at] : [])));
  const pages = all?.data.length ? { pages: pageRows(all.data, keywords), pagesFrom: "all" as const } : { pages: pagesOf(keywords).slice(0, KEYWORD_PAGES), pagesFrom: "keywords" as const };
  return {
    domain,
    scope: target.scope,
    country,
    overview: ov?.data ?? ranked.overview,
    keywords,
    more,
    ...pages,
    competitors: comp?.data ?? [],
    history: months?.data ?? [],
    cost: Math.round(spend.total * 10000) / 10000,
    cached: spend.total === 0,
    updated: new Date(updated).toISOString(),
  };
}
