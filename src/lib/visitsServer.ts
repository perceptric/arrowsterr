import "server-only";
import { createHash, createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import DISPOSABLE_LIST from "disposable-email-domains/index.json" with { type: "json" };
import FREE_LIST from "free-email-domains";
import { CACHE_DAYS, cleanPath, isCompanyDomain, isSiteKey, MIN_SHARE, MONTHLY_LOOKUPS, nameFromDomain, publicIp, sourceOf } from "./visits";

// Visit tracking on the server (docs/visitors.md, the same pipeline as Claritia's 227). One message from the tag on
// the team's site becomes at most one page view on the visitor's row for the day. A key that isn't one, a page from
// another site, or a database that's down drops the view without a word: the site never waits and never sees an
// error. The company is MoltSets' IP to company (the suite's account, MOLTSETS_API_KEY), read from the 30-day cache
// first and capped each month per workspace; without the key, or past the cap, visits are kept with no company. The
// address is only ever kept as a salted hash in that cache.

// ─────────────── form fills ───────────────

const DISPOSABLE = new Set<string>(DISPOSABLE_LIST as string[]);
const FREE = new Set<string>(FREE_LIST as string[]);

export type Fill = { email: string; name: string; page: string; company: { domain: string; name: string } | null };

/**
 * What a form fill on the site says about its visitor, or null when it says nothing we'd trust: an email that
 * isn't one, or a throwaway inbox. A work email (not Gmail and the like, not the site's own) names the company too.
 * Gmail's dots and any +tag are kept as typed: the person is shown the way they wrote it.
 */
export function cleanFill(raw: { email?: unknown; name?: unknown; page?: unknown }, site: string): Fill | null {
  const email = (typeof raw.email === "string" ? raw.email : "").trim().toLowerCase().slice(0, 254);
  const m = email.match(/^[^@\s"'<>,;]+@([a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,})$/);
  if (!m) return null;
  const domain = m[1];
  if (DISPOSABLE.has(domain)) return null;
  const name = (typeof raw.name === "string" ? raw.name : "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
  const work = !FREE.has(domain) && isCompanyDomain(domain, site);
  return {
    email,
    name: name.includes("@") ? "" : name,
    page: cleanPath(raw.page) ?? "/",
    company: work ? { domain, name: nameFromDomain(domain) } : null,
  };
}

type Company = { domain: string; name: string | null; share: number };
export type Fetch = typeof fetch;
export type TrackDeps = {
  /** MoltSets' IP to company; the real one by default. */
  lookup?: (ip: string, key: string) => Promise<Company[]>;
  /** The MoltSets key; MOLTSETS_API_KEY by default. */
  moltsetsKey?: string | null;
  now?: number;
  secret?: string;
};
export type Seen = {
  key: string;
  /** The host of the page, from the request's Origin (or Referer). */
  host: string | null;
  ip: string;
  ua: string;
};
export type PageView = Seen & {
  path: string;
  referrer: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  paid: boolean;
  country: string | null;
  city: string | null;
};
export type Outcome = "no_key" | "wrong_host" | "recorded";

const MOLTSETS_API = "https://api.moltsets.com/api/v1/tools";
const TRIES = 3;
const BASE_WAIT_MS = 400;
const TIMEOUT_MS = 8_000;
const SITE_TTL_MS = 5 * 60_000;
const MAX_SITES = 5_000;

const secret = () => process.env.CRON_SECRET?.trim() || process.env.SUPABASE_SECRET_KEY?.trim() || "arrowsterr";

/** A salted hash of an address: the same network gives the same hash, and the address can't be read back. */
export const ipHash = (ip: string, salt = secret()) => createHash("sha256").update(`visitors:${salt}:${ip}`).digest("hex").slice(0, 40);

/** One visitor on one site on one day: 32 hex characters. The same person on another day is someone new. */
export const visitorHash = (ip: string, ua: string, site: string, day: string, key = secret()) =>
  createHmac("sha256", key).update(`${ip}|${ua}|${site}|${day}`).digest("hex").slice(0, 32);
const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10);

class Hiccup extends Error {}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * MoltSets' ip_to_company: the companies on an address, biggest share first. Timeouts, network errors and 5xx are
 * tried again with growing waits; a 429 (the plan's fair use) and anything else are thrown at once.
 */
export async function ipToCompany(ip: string, key: string, f: Fetch = fetch, wait: (ms: number) => Promise<void> = sleep): Promise<Company[]> {
  for (let i = 0; ; i++) {
    try {
      let res: Response;
      try {
        res = await f(`${MOLTSETS_API}/ip_to_company`, {
          method: "POST",
          headers: { Authorization: `Bearer ${key.trim()}`, "Content-Type": "application/json" },
          body: JSON.stringify({ ip_address: ip }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (e) {
        throw new Hiccup(e instanceof Error ? e.message : "network");
      }
      if (res.status >= 500) throw new Hiccup(`MoltSets ${res.status}`);
      const body = obj(await res.json().catch(() => ({})));
      if (!res.ok) throw new Error(`MoltSets ${res.status}: ${String(obj(body.error).code ?? "error")}`);
      if (body.status !== "ok") return [];
      const list = obj(body.results).companies;
      return (Array.isArray(list) ? list : [])
        .map((c) => {
          const o = obj(c);
          const domain = String(o.domain ?? "")
            .toLowerCase()
            .replace(/^[a-z]+:\/\//, "")
            .replace(/^www\./, "")
            .replace(/[/?#:].*$/, "");
          const name = typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 200) : null;
          return { domain, name, share: Number(o.percentage) || 0 };
        })
        .filter((c) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(c.domain))
        .sort((a, b) => b.share - a.share);
    } catch (e) {
      if (!(e instanceof Hiccup) || i >= TRIES - 1) throw e;
      await wait(BASE_WAIT_MS * 2 ** i);
    }
  }
}

type Site = { brand_id: string; workspace_id: string; domain: string };
const sites = new Map<string, { site: Site | null; until: number }>();
/** Forget the sites read for keys: after a site's domain changes, and in tests. */
export const forgetSites = () => sites.clear();

async function siteOf(db: SupabaseClient, key: string, now: number): Promise<Site | null> {
  const hit = sites.get(key);
  if (hit && hit.until > now) return hit.site;
  const { data, error } = await db.rpc("visitor_site_of", { p_key: key });
  if (error) throw new Error(error.message);
  const s = obj(data);
  const site =
    typeof s.brand_id === "string" && typeof s.workspace_id === "string" && typeof s.domain === "string"
      ? { brand_id: s.brand_id, workspace_id: s.workspace_id, domain: s.domain }
      : null;
  if (sites.size > MAX_SITES) sites.clear();
  sites.set(key, { site, until: now + SITE_TTL_MS });
  return site;
}

const onSite = (host: string | null, domain: string) => {
  const h = (host ?? "").toLowerCase().split(":")[0] ?? "";
  return h === domain || h.endsWith(`.${domain}`);
};

/** The company behind an address: the cache first (free), then one lookup from the workspace's month. */
async function companyOf(db: SupabaseClient, site: Site, ip: string, deps: TrackDeps, now: number): Promise<{ domain: string; name: string } | null> {
  const key = deps.moltsetsKey === undefined ? process.env.MOLTSETS_API_KEY?.trim() : deps.moltsetsKey;
  const addr = publicIp(ip);
  if (!key || !addr) return null;
  const hash = ipHash(addr, deps.secret);
  const cached = await db.from("site_ip_cache").select("domain, name, checked_at").eq("ip_hash", hash).maybeSingle();
  const c = cached.data as { domain: string | null; name: string | null; checked_at: string } | null;
  let found: { domain: string; name: string | null } | null;
  if (c && now - Date.parse(c.checked_at) < CACHE_DAYS * 86_400_000) {
    found = c.domain ? { domain: c.domain, name: c.name } : null;
  } else {
    const took = await db.rpc("site_lookup_take", { p_ws: site.workspace_id, p_max: MONTHLY_LOOKUPS });
    if (took.error || took.data !== true) return null;
    let list: Company[];
    try {
      list = await (deps.lookup ?? ((i, k) => ipToCompany(i, k)))(addr, key);
    } catch (e) {
      // Already retried: this view is kept with no company, and the next one from that network asks again.
      console.error("[visits] lookup:", e instanceof Error ? e.message : e);
      return null;
    }
    const top = list[0];
    found = top && top.share >= MIN_SHARE ? top : null;
    await db.rpc("site_ip_remember", { p_hash: hash, p_domain: found?.domain ?? null, p_name: found?.name ?? null });
  }
  if (!found || !isCompanyDomain(found.domain, site.domain)) return null;
  return { domain: found.domain, name: found.name ?? nameFromDomain(found.domain) };
}

async function where(db: SupabaseClient, v: Seen, deps: TrackDeps, now: number) {
  if (!isSiteKey(v.key)) return null;
  const site = await siteOf(db, v.key, now);
  if (!site || !onSite(v.host, site.domain)) return { site, visitor: "" };
  return { site, visitor: visitorHash(v.ip, v.ua, site.brand_id, dayOf(now), deps.secret) };
}

/** One page view. Returns what happened, for tests and logs; the tag always gets the same empty answer. */
export async function recordView(db: SupabaseClient, v: PageView, deps: TrackDeps = {}): Promise<Outcome> {
  const now = deps.now ?? Date.now();
  const w = await where(db, v, deps, now);
  if (!w?.site) return "no_key";
  if (!w.visitor) return "wrong_host";
  const company = await companyOf(db, w.site, v.ip, deps, now);
  const { error } = await db.rpc("site_visit_add", {
    p_brand: w.site.brand_id,
    p_host: (v.host ?? "").split(":")[0],
    p_visitor: w.visitor,
    p_path: v.path,
    p_source: sourceOf({ referrer: v.referrer, site: w.site.domain, utmSource: v.utmSource, utmMedium: v.utmMedium, paid: v.paid }),
    p_referrer: v.referrer && !onSite(v.referrer, w.site.domain) ? v.referrer : null,
    p_country: v.country,
    p_city: v.city,
    p_company_domain: company?.domain ?? null,
    p_company_name: company?.name ?? null,
  });
  if (error) throw new Error(error.message);
  return "recorded";
}

/** Time the page was in front, added when the visitor leaves it. */
export async function recordTime(db: SupabaseClient, v: Seen & { ms: number }, deps: TrackDeps = {}) {
  const now = deps.now ?? Date.now();
  const w = await where(db, v, deps, now);
  if (!w?.visitor || !Number.isFinite(v.ms) || v.ms <= 0) return false;
  const { error } = await db.rpc("site_visit_time", { p_brand: w.site!.brand_id, p_visitor: w.visitor, p_ms: Math.round(v.ms) });
  if (error) throw new Error(error.message);
  return true;
}

/** A form filled on the site with an email in it: today's visit is the person who typed it. */
export async function recordFill(db: SupabaseClient, v: Seen & { email: unknown; name: unknown; page: unknown }, deps: TrackDeps = {}) {
  const now = deps.now ?? Date.now();
  const w = await where(db, v, deps, now);
  if (!w?.visitor) return false;
  const fill = cleanFill(v, w.site!.domain);
  if (!fill) return false;
  const { data, error } = await db.rpc("site_visit_fill", {
    p_brand: w.site!.brand_id,
    p_visitor: w.visitor,
    p_email: fill.email,
    p_name: fill.name,
    p_page: fill.page,
    p_company_domain: fill.company?.domain ?? null,
    p_company_name: fill.company?.name ?? null,
  });
  if (error) throw new Error(error.message);
  return data === true;
}
