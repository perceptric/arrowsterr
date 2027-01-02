import "server-only";
// Zippie's tools for the Research pages: any site's Google traffic, keywords and pages, sites side by side, one
// keyword in depth, backlinks and the keyword gap. They run the pages' own code, so they share the pages' saved
// results, task costs and rules: editors run lookups, viewers see what's saved from the last 30 days.

import { backlinkReport, backlinkTarget } from "./backlinkReport";
import { dfsReady, NOT_SAVED, savedOnly } from "./dataforseo";
import { domainReport } from "./domainReport";
import { requireTrack, take } from "./entitlements";
import { gapReport } from "./gapServer";
import { bulkDomains, parseTarget, Spend, type Scope } from "./keywords";
import { keywordReport } from "./kwReport";
import { planError, ToolError } from "./mcp/protocol";
import { metered, meterTotal } from "./meter";
import { TASK_COST } from "./plans";
import { DOMAIN_DAYS, domainCountry, MARKETS, marketOf, type Keyword, type KwSummary } from "./research";
import { normalizeSite } from "./site";
import { brandOf } from "./zippieBrand";
import type { ToolCtx, ZippieTool } from "./zippieTools";

const COMPARE_MAX = 50;
const ROWS = 25;
const ROWS_MAX = 100;

const str = (v: unknown, n = 300) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const rowsOf = (v: unknown) => Math.min(ROWS_MAX, Math.max(1, Math.round(Number(v) || ROWS)));
const countryArg = { type: "string", description: "Whose Google, like United States or Germany. Leave out for the brand's own country." };
const limitArg = { type: "number", description: `Rows in each list. Default ${ROWS}, max ${ROWS_MAX}.` };

/**
 * One paid lookup. It has its own meter: the chat's always holds Claude's cost, so only this one can tell a saved
 * result (free) from a fresh one, and a chat that fails later can't hand the same tasks back twice.
 */
async function lookup<T>(ctx: ToolCtx, label: string, tasks: number, run: () => Promise<T>): Promise<{ data: T; tasks_used: number }> {
  const locked = await requireTrack(ctx.ws, "seo");
  if (locked) throw await planError(locked, "locked");
  if (!dfsReady()) throw new ToolError("Google research data isn't set up on the server.");
  if (!ctx.canEdit) {
    const saved = await savedOnly(run).catch(() => ({ data: null }));
    if (saved.data === null) throw new ToolError(NOT_SAVED);
    return { data: saved.data, tasks_used: 0 };
  }
  return metered(ctx.ws, `zippie ${label}`, async () => {
    const took = await take(ctx.ws, "tasks", tasks);
    if (!took.ok) throw await planError(took.response);
    let data: T;
    try {
      data = await run();
    } catch (e) {
      await took.giveBack();
      throw e;
    }
    const fresh = meterTotal() > 0;
    if (!fresh) await took.giveBack();
    return { data, tasks_used: fresh ? tasks : 0 };
  });
}

/** The brand's site and country, for lookups about the brand or in its market. */
async function siteOf(ctx: ToolCtx, arg: unknown) {
  const brand = await brandOf(ctx, arg);
  const { data } = await ctx.db.from("sites").select("domain, profile").eq("brand_id", brand.id).eq("workspace_id", ctx.ws).maybeSingle();
  const site = data as { domain: string; profile: { country?: string } | null } | null;
  return { name: brand.name, domain: normalizeSite(site?.domain ?? brand.domain)?.domain ?? brand.domain, country: site?.profile?.country };
}

/** The country asked for, else the brand's, else the United States. */
async function countryOf(ctx: ToolCtx, args: Record<string, unknown>): Promise<string> {
  const asked = str(args.country, 60);
  if (asked) {
    const hit = Object.keys(MARKETS).find((c) => c.toLowerCase() === asked.toLowerCase());
    if (!hit) throw new ToolError(`No Google data for "${asked}". Use a country's full English name, like United States.`);
    return hit;
  }
  const own = (await siteOf(ctx, args.brand).catch(() => null))?.country;
  return own && MARKETS[own] ? own : "United States";
}

const keywordRow = (k: Keyword) => ({ keyword: k.keyword, position: k.rank ?? null, volume: k.volume, difficulty: k.kd, intent: k.intent, visits: Math.round(k.etv ?? 0), url: k.url ?? null });
const summaryRow = (k: KwSummary) => ({ keyword: k.keyword, volume: k.volume, difficulty: k.kd, cpc: k.cpc, intent: k.intent });

export const RESEARCH_TOOLS: ZippieTool[] = [
  {
    name: "domain_research",
    label: "Researching the domain",
    description: `Domain research on any website, whoever owns it: a competitor, a prospect or the brand. Estimated visits a month from Google, how many keywords it ranks for and where, the last 12 months, its best keywords, its top pages and its closest competitors. Use it whenever someone asks for the traffic, SEO performance, rankings, keywords or top pages of a site, such as "check mio.xyz". It needs no Search Console or GA4. The numbers are estimates, so say so. Uses ${TASK_COST.domain} tasks, or none when the same site was looked up in the last ${DOMAIN_DAYS} days.`,
    input_schema: {
      type: "object",
      properties: {
        domain: { type: "string", description: "The site, folder or page, like acme.com or acme.com/blog." },
        scope: { type: "string", enum: ["domain", "subdomain", "subfolder", "url"], description: "How much of it: the whole domain (default), one subdomain, a folder or a single page." },
        country: countryArg,
        limit: limitArg,
      },
      required: ["domain"],
    },
    async run(ctx, args) {
      const scope: Scope = (["domain", "subdomain", "subfolder", "url"] as const).find((s) => s === args.scope) ?? "domain";
      const target = parseTarget(str(args.domain), scope);
      if (!target) throw new ToolError(scope === "domain" || scope === "subdomain" ? "Give a website, like acme.com." : "Give an address with a path, like acme.com/blog.");
      const country = domainCountry(await countryOf(ctx, args));
      const limit = rowsOf(args.limit);
      const { data: r, tasks_used } = await lookup(ctx, "domain research", TASK_COST.domain, () => domainReport(target, country, false, new Spend()));
      if (!r.overview?.keywords && !r.keywords.length) return { domain: r.domain, country, tasks_used, note: `Google shows no rankings for ${r.domain} in ${country} yet. Check the spelling, or try another country.` };
      const o = r.overview;
      return {
        domain: r.domain,
        scope,
        country,
        estimates: true,
        visits_a_month: o?.traffic ?? null,
        ranking_keywords: o?.keywords ?? null,
        positions: o ? { top_3: o.top3, top_10: o.top10, top_20: o.top20, top_100: o.top100 } : null,
        new_keywords: o?.newKw ?? null,
        lost_keywords: o?.lostKw ?? null,
        history: (r.history ?? []).slice(-12).map((h) => ({ month: h.month, visits: h.traffic, keywords: h.keywords })),
        top_keywords: [...r.keywords].sort((a, b) => (b.etv ?? 0) - (a.etv ?? 0)).slice(0, limit).map(keywordRow),
        top_pages: r.pages.slice(0, limit).map((p) => ({ url: p.url, visits: p.traffic, keywords: p.keywords, top_keyword: p.top || null })),
        competitors: r.competitors.map((c) => ({ domain: c.domain, shared_keywords: c.shared, keywords: c.keywords, visits: c.traffic })),
        tasks_used,
      };
    },
  },
  {
    name: "compare_domains",
    label: "Comparing domains",
    description: `Up to ${COMPARE_MAX} websites side by side: each one's estimated visits a month from Google, ranking keywords and what that traffic would cost in ads, most visits first. Use it for "who gets more traffic" or a list of sites. For one site in depth, use domain_research. Uses ${TASK_COST.bulk(COMPARE_MAX)} tasks, or none when every site is saved from the last ${DOMAIN_DAYS} days.`,
    input_schema: { type: "object", properties: { domains: { type: "array", items: { type: "string" } }, country: countryArg }, required: ["domains"] },
    async run(ctx, args) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can compare domains.");
      const given = Array.isArray(args.domains) ? args.domains : [];
      const hosts = [...new Set(given.map((d) => parseTarget(str(d), "domain")?.host).filter((h): h is string => Boolean(h)))];
      if (!hosts.length) throw new ToolError("Give the websites, like acme.com.");
      if (hosts.length > COMPARE_MAX) throw new ToolError(`Up to ${COMPARE_MAX} sites at a time. This list has ${hosts.length}. Longer lists run on the Domain research page.`);
      const country = domainCountry(await countryOf(ctx, args));
      const { data, tasks_used } = await lookup(ctx, "compare domains", TASK_COST.bulk(hosts.length), () => bulkDomains(hosts.map((target) => ({ target, kind: "domain" as const })), marketOf(country), new Spend(), DOMAIN_DAYS));
      const sites = data.map((r) => ({ domain: r.target, visits_a_month: r.traffic, ranking_keywords: r.keywords, worth_in_ads_usd: r.value }));
      return { country, estimates: true, sites: sites.sort((a, b) => (b.visits_a_month ?? -1) - (a.visits_a_month ?? -1)), tasks_used };
    },
  },
  {
    name: "keyword_report",
    label: "Researching the keyword",
    description: `One keyword in depth, as on the Keyword research page: searches a month, difficulty, cost per click, intent and trend, related searches, questions people ask, and who ranks on Google now with their traffic and the sites its AI Overview cites. For a list of keyword ideas only, use keyword_research. Uses ${TASK_COST.keyword} tasks, or none when it's saved from the last 30 days.`,
    input_schema: { type: "object", properties: { keyword: { type: "string" }, country: countryArg, device: { type: "string", enum: ["desktop", "mobile"] }, limit: limitArg }, required: ["keyword"] },
    async run(ctx, args) {
      const keyword = str(args.keyword, 80);
      if (!keyword) throw new ToolError("Give a keyword.");
      const country = await countryOf(ctx, args);
      const limit = rowsOf(args.limit);
      const { data: r, tasks_used } = await lookup(ctx, "keyword report", TASK_COST.keyword, () => keywordReport(keyword, country, args.device === "mobile" ? "mobile" : "desktop"));
      return {
        keyword: r.keyword,
        country,
        device: r.device,
        overview: r.overview ? { ...summaryRow(r.overview), trend: r.overview.trend } : null,
        related: { total: r.variations.total, keywords: r.variations.rows.slice(0, limit).map(summaryRow) },
        questions: { total: r.questions.total, keywords: r.questions.rows.slice(0, limit).map(summaryRow) },
        google: r.serp
          ? {
              features: r.serp.features,
              ai_overview: { shown: r.serp.aio.shown, cites: r.serp.aio.cites.slice(0, 10) },
              results: r.serp.rows.slice(0, limit).map((x) => ({ rank: x.rank, title: x.title, url: x.url, page_visits: x.traffic, page_keywords: x.keywords, cited_by_ai: x.aiCited })),
            }
          : null,
        tasks_used,
      };
    },
  },
  {
    name: "get_backlinks",
    label: "Reading backlinks",
    description: `Who links to any website or page: total links and linking sites, its authority score (0 to 100), the last 12 months, the strongest linking sites, their links and the anchor words. Use it for backlinks, referring domains, link building or authority. Uses ${TASK_COST.backlinks} tasks, or none when it's saved from the last 30 days.`,
    input_schema: { type: "object", properties: { target: { type: "string", description: "A site, like acme.com, or one page, like acme.com/blog/post." }, limit: limitArg }, required: ["target"] },
    async run(ctx, args) {
      const target = backlinkTarget(str(args.target, 2000));
      if (!target) throw new ToolError("Give a site, like acme.com, or a page, like acme.com/blog/post.");
      const limit = rowsOf(args.limit);
      const { data: r, tasks_used } = await lookup(ctx, "backlinks", TASK_COST.backlinks, () => backlinkReport(target, new Spend()));
      return {
        target: r.target,
        scope: r.scope,
        authority: r.rank,
        backlinks: r.backlinks,
        linking_sites: r.domains,
        linking_sites_followed: r.followedDomains,
        broken_links: r.broken,
        spam_score: r.spam,
        history: r.history.map((h) => ({ month: h.month, backlinks: h.backlinks, linking_sites: h.domains, new_sites: h.newDomains, lost_sites: h.lostDomains })),
        top_linking_sites: r.referring.slice(0, limit).map((d) => ({ domain: d.domain, authority: d.rank, links: d.backlinks, first_seen: d.firstSeen })),
        top_links: r.links.slice(0, limit).map((l) => ({ from: l.from, title: l.title, to: l.to, anchor: l.anchor, followed: l.follow, authority: l.rank })),
        anchors: r.anchors.slice(0, limit).map((a) => ({ anchor: a.anchor, linking_sites: a.domains })),
        tasks_used,
      };
    },
  },
  {
    name: "keyword_gap",
    label: "Finding the keyword gap",
    description: `The keyword gap between the brand and one competitor on Google: keywords only the competitor ranks for, ones both rank for with each position, and ones only the brand ranks for, most searched first. Use it for "what do they rank for that we don't" and content ideas. Uses ${TASK_COST.gap} tasks, or none when the same pair is saved from the last 30 days.`,
    input_schema: { type: "object", properties: { competitor: { type: "string", description: "The competitor's website, like acme.com." }, brand: { type: "string" }, limit: limitArg }, required: ["competitor"] },
    async run(ctx, args) {
      if (!ctx.canEdit) throw new ToolError("Only editors and admins can run a keyword gap.");
      const them = normalizeSite(str(args.competitor))?.domain;
      if (!them) throw new ToolError("Give the competitor's website, like acme.com.");
      const site = await siteOf(ctx, args.brand);
      if (them === site.domain) throw new ToolError("That's the brand's own site. Give a competitor's.");
      const limit = rowsOf(args.limit);
      const { data: g, tasks_used } = await lookup(ctx, "keyword gap", TASK_COST.gap, () => gapReport(site.domain, them, marketOf(site.country), new Spend()));
      const row = (k: (typeof g.missing)[number]) => ({ keyword: k.keyword, volume: k.volume, difficulty: k.kd, intent: k.intent, their_position: k.them, our_position: k.you });
      return { brand: site.name, our_site: site.domain, competitor: them, totals: { only_them: g.totals.missing, both: g.totals.shared, only_us: g.totals.only }, only_them: g.missing.slice(0, limit).map(row), both: g.shared.slice(0, limit).map(row), only_us: g.only.slice(0, limit).map(row), tasks_used };
    },
  },
];
