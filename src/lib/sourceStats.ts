// The Sources page's own numbers, from saved AI answers. Pure, so tests can cover it. The lists of sites and pages come
// from metrics.ts.

import { isAnswered, type Chat, type Run } from "./chats.ts";
import { ownsDomain, siteOf, type Filter, type Point } from "./metrics.ts";

const cites = (c: Chat, site: string) => c.sources.some((s) => ownsDomain(siteOf(s), site));
const names = (c: Chat, brand: string) => c.brands.some((b) => b.name.toLowerCase() === brand.toLowerCase());

/** One point a day: the share of that day's answers that cite each site. */
export function siteTrend(runs: Run[], sites: string[], filter: Filter): Point[] {
  const byDay = new Map<string, Chat[]>();
  for (const r of runs) {
    const day = r.at.slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), ...r.chats.filter((c) => filter(c) && isAnswered(c))]);
  }
  return [...byDay.entries()]
    .filter(([, chats]) => chats.length)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, chats]) => ({
      label: new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric" }),
      at: day,
      values: Object.fromEntries(sites.map((s) => [s, (chats.filter((c) => cites(c, s)).length / chats.length) * 100])),
    }));
}

/** For each cited site: the share of the answers citing it that name the brand, and the models that cite it, most first. */
export function siteReach(chats: Chat[], brand: string): Map<string, { named: number; engines: string[] }> {
  const by = new Map<string, Chat[]>();
  for (const c of chats) for (const site of new Set(c.sources.map(siteOf))) {
    const list = by.get(site);
    if (list) list.push(c);
    else by.set(site, [c]);
  }
  return new Map(
    [...by].map(([site, list]) => {
      const engines = new Map<string, number>();
      for (const c of list) engines.set(c.engine, (engines.get(c.engine) ?? 0) + 1);
      return [site, { named: (list.filter((c) => names(c, brand)).length / list.length) * 100, engines: [...engines].sort((a, b) => b[1] - a[1]).map(([e]) => e) }];
    }),
  );
}
