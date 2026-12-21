import "server-only";
import { createHash } from "node:crypto";
import { promises as dns } from "node:dns";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminClient } from "./serverAuth";
import { trackerOrigin } from "./umami";
import { checkIdentify, cleanEmail, clientIp, isStrict, netOf, readIpinfo, sessionIdOf } from "./visitorCheck";
import type { Evidence, EvidenceSource, Network } from "./visitorId";

// Visitor ID on the server (docs/visitor-id.md):
//   noteVisit: on a visit, find who owns the visitor's network and remember the network for that visitor.
//   recordIdentity: a form email or a sign-in from the site, checked and saved as evidence.
//   loadIdentity: everything the Visitors page needs to work out each visitor's company and person.
// Nothing here runs unless the brand turned Visitor ID on, and nothing runs when the browser sends Global
// Privacy Control. In the EU, the UK and Switzerland the visitor must agree through the site's consent tool first.

export type SiteSettings = { companies: boolean; people: boolean; teamDomains: string[]; blocked: string[] };
type Site = { brandId: string; workspaceId: string; domain: string; settings: SiteSettings };

const sites = new Map<string, { site: Site | null; at: number }>();

/** The brand behind an Umami website id, with its Visitor ID settings. Cached for a minute. */
export async function siteOf(website: string): Promise<Site | null> {
  const hit = sites.get(website);
  if (hit && Date.now() - hit.at < 60_000) return hit.site;
  const db = adminClient();
  if (!db || !/^[\w-]{8,64}$/.test(website)) return null;
  const { data: b } = await db.from("brands").select("id, workspace_id, domain").eq("umami_website_id", website).limit(1).maybeSingle();
  let site: Site | null = null;
  if (b) {
    const { data: s } = await db.from("visitor_id_settings").select("companies, people, team_domains, blocked_networks").eq("brand_id", b.id).maybeSingle();
    site = {
      brandId: b.id as string,
      workspaceId: b.workspace_id as string,
      domain: b.domain as string,
      settings: settingsOf(s, b.domain as string),
    };
  }
  if (sites.size > 5000) sites.clear();
  sites.set(website, { site, at: Date.now() });
  return site;
}
/** Settings saved on the Visitors page take effect at once on this server. */
export const forgetSite = (website: string) => sites.delete(website);

/** A settings row as the app uses it. Your own domain always counts as your team. */
export function settingsOf(row: Record<string, unknown> | null, domain: string): SiteSettings {
  const own = domain.toLowerCase().replace(/^www\./, "");
  const team = Array.isArray(row?.team_domains) ? (row.team_domains as string[]) : [];
  return {
    companies: row?.companies === true,
    people: row?.people === true,
    teamDomains: [...new Set([own, ...team])],
    blocked: Array.isArray(row?.blocked_networks) ? (row.blocked_networks as string[]) : [],
  };
}

// ─────────────── networks ───────────────

const NETWORK_DAYS = 30;
const networks = new Map<string, { n: Network | null; at: number }>();

/** Who owns a network: from memory, then the shared cache (30 days), then IPinfo. Null without IPINFO_TOKEN. */
export async function networkOf(net: string, ip: string): Promise<Network | null> {
  const hit = networks.get(net);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.n;
  const db = adminClient();
  let n: Network | null = null;
  const { data } = (await db?.from("visitor_networks").select("net, domain, name, kind, confidence, country, fetched_at").eq("net", net).maybeSingle()) ?? { data: null };
  if (data && Date.now() - Date.parse(data.fetched_at as string) < NETWORK_DAYS * 864e5) n = data as unknown as Network;
  else {
    const token = process.env.IPINFO_TOKEN?.trim();
    if (token) {
      // The Business plan's core API has company data. The free Lite API only knows the network owner and country.
      const company = process.env.IPINFO_COMPANY?.trim() === "1";
      const url = company ? `https://ipinfo.io/${encodeURIComponent(ip)}/json` : `https://api.ipinfo.io/lite/${encodeURIComponent(ip)}`;
      try {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
        if (res.ok) {
          n = readIpinfo(await res.json(), net);
          await db?.from("visitor_networks").upsert({ ...n, vendor: "ipinfo", fetched_at: new Date().toISOString() });
        } else if (res.status !== 404) console.error(`IPinfo lookup failed (${res.status})`);
      } catch (e) {
        console.error("IPinfo lookup failed:", e instanceof Error ? e.message : e);
        return data ? (data as unknown as Network) : null; // keep the stale answer rather than none
      }
    }
  }
  if (networks.size > 20_000) networks.clear();
  networks.set(net, { n, at: Date.now() });
  return n;
}

/** The visitor's country: the CDN's header when there is one, else the network's. */
const countryOf = (h: Headers, n: Network | null) => {
  const c = (h.get("cf-ipcountry") ?? "").toUpperCase();
  return /^[A-Z]{2}$/.test(c) && c !== "XX" ? c : (n?.country ?? null);
};

// Visitors already noted on this server, so each one costs one database write per 6 hours at most.
const noted = new Map<string, number>();

/**
 * Remembers the network a visitor came from, which is what names their company. Skipped for Global Privacy
 * Control, and in strict regions until the site's consent tool says yes.
 */
export async function noteVisit(o: { website: string; sessionId: string; headers: Headers; consent?: boolean }): Promise<void> {
  try {
    const key = `${o.website}:${o.sessionId}`;
    if (!o.consent && Date.now() - (noted.get(key) ?? 0) < 6 * 3600_000) return;
    const site = await siteOf(o.website);
    if (!site || !(site.settings.companies || site.settings.people)) return;
    if (o.headers.get("sec-gpc") === "1") return;
    const ip = clientIp(o.headers);
    const net = netOf(ip);
    const n = net ? await networkOf(net, ip) : null;
    const country = countryOf(o.headers, n);
    if (isStrict(country) && !o.consent) return;
    if (noted.size > 100_000) noted.clear();
    noted.set(key, Date.now());
    const db = adminClient();
    const row = { brand_id: site.brandId, session_id: o.sessionId, workspace_id: site.workspaceId, net, country, ...(o.consent ? { consent: true } : {}) };
    await db?.from("visitor_sessions").upsert(row, { onConflict: "brand_id,session_id", ignoreDuplicates: !o.consent });
  } catch (e) {
    console.error("Visitor ID could not note a visit:", e instanceof Error ? e.message : e);
  }
}

// ─────────────── Umami ───────────────

/** The headers Umami needs to see the visitor, not our server: their IP, browser and language. */
export function umamiHeaders(h: Headers): Record<string, string> {
  const out: Record<string, string> = { "Content-Type": "application/json", "User-Agent": h.get("user-agent") ?? "" };
  const ip = clientIp(h);
  if (ip) {
    out["X-Forwarded-For"] = ip;
    out["X-Client-IP"] = ip;
  }
  for (const k of ["x-umami-cache", "accept-language", "cf-ipcountry"]) {
    const v = h.get(k);
    if (v) out[k] = v;
  }
  return out;
}

/** Sends one event to Umami as the visitor, and reads back Umami's id for them. */
export async function sendToUmami(h: Headers, body: string): Promise<{ status: number; text: string; type: string; sessionId: string | null }> {
  const res = await fetch(`${trackerOrigin()}/api/send`, { method: "POST", headers: umamiHeaders(h), body, signal: AbortSignal.timeout(10_000) });
  const text = await res.text();
  return { status: res.status, text, type: res.headers.get("content-type") ?? "text/plain", sessionId: res.ok ? sessionIdOf(text) : null };
}

// ─────────────── identity ───────────────

const MX_DAYS = 7;
const mx = new Map<string, { ok: boolean; at: number }>();
/** Does the email's domain take mail? Catches typos like gmial.com. A DNS outage lets the email through. */
async function takesMail(domain: string): Promise<boolean> {
  const hit = mx.get(domain);
  if (hit && Date.now() - hit.at < MX_DAYS * 864e5) return hit.ok;
  let ok: boolean;
  try {
    ok = (await dns.resolveMx(domain)).some((r) => r.exchange && r.exchange !== ".");
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code !== "ENOTFOUND" && code !== "ENODATA" && code !== "ENONAME") return true;
    ok = await dns.resolve4(domain).then((a) => a.length > 0, () => false);
  }
  if (mx.size > 50_000) mx.clear();
  mx.set(domain, { ok, at: Date.now() });
  return ok;
}

// Each browser can send 20 identities per 10 minutes. Real people send one or two.
const recent = new Map<string, number[]>();
function allow(h: Headers): boolean {
  const key = createHash("sha256").update(`${clientIp(h)}|${h.get("user-agent") ?? ""}`).digest("base64url");
  const now = Date.now();
  const list = (recent.get(key) ?? []).filter((t) => now - t < 600_000);
  if (list.length >= 20) return false;
  list.push(now);
  if (recent.size > 50_000) recent.clear();
  recent.set(key, list);
  return true;
}

export type IdentityBody = {
  kind?: unknown;
  website?: unknown;
  hostname?: unknown;
  path?: unknown;
  title?: unknown;
  language?: unknown;
  screen?: unknown;
  consent?: unknown;
  email?: unknown;
  userId?: unknown;
  iat?: unknown;
  token?: unknown;
  form?: unknown;
};
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** A form email, a sign-in or a consent change from a customer's site. Anything that fails a check is dropped. */
export async function recordIdentity(h: Headers, b: IdentityBody): Promise<"ok" | "skipped"> {
  const website = text(b.website, 64);
  const kind = b.kind === "form" || b.kind === "identify" || b.kind === "consent" ? b.kind : null;
  if (!kind || h.get("sec-gpc") === "1" || !allow(h)) return "skipped";
  const site = await siteOf(website);
  if (!site) return "skipped";
  const consent = b.consent === "granted";
  const path = text(b.path, 300).split(/[?#]/)[0] || "/";

  // Umami says which visitor this is, from the same IP and browser as their page views.
  const event = (name: string, data: Record<string, string>) =>
    JSON.stringify({
      type: "event",
      payload: { website, hostname: text(b.hostname, 253), url: path, title: text(b.title, 200), language: text(b.language, 35), screen: text(b.screen, 11), name, data },
    });

  if (kind === "consent") {
    if (!consent || !(site.settings.companies || site.settings.people)) return "skipped";
    const sent = await sendToUmami(h, event("Consent", {}));
    if (!sent.sessionId) return "skipped";
    await noteVisit({ website, sessionId: sent.sessionId, headers: h, consent: true });
    return "ok";
  }

  if (!site.settings.people) return "skipped";
  const clean = cleanEmail(b.email, site.settings.teamDomains);
  if ("rejected" in clean) return "skipped";
  if (clean.class !== "free" && !(await takesMail(clean.domain))) return "skipped";

  // A signed sign-in is proven. A bad signature is kept as an unsigned one, which counts for less.
  const userId = text(typeof b.userId === "number" ? String(b.userId) : b.userId, 128) || null;
  let source: EvidenceSource = kind === "form" ? "form" : "identify";
  const db = adminClient();
  if (!db) return "skipped";
  if (kind === "identify" && typeof b.token === "string" && userId) {
    const { data: s } = await db.from("visitor_id_secrets").select("secret, old_secret").eq("brand_id", site.brandId).maybeSingle();
    const secrets = [s?.secret, s?.old_secret].filter((x): x is string => typeof x === "string" && x.length > 0);
    if (checkIdentify(secrets, { website, userId, email: String(b.email), iat: Number(b.iat), token: b.token })) source = "identify_signed";
  }

  if (isStrict(countryOf(h, await networkFor(h))) && !consent) return "skipped";
  const sent = await sendToUmami(h, event("Identified", { via: source === "form" ? "Form" : "Sign-in" }));
  if (!sent.sessionId) return "skipped";
  await noteVisit({ website, sessionId: sent.sessionId, headers: h, consent });

  let personId: string | null = null;
  if (clean.class === "work" || clean.class === "free") {
    const row = { brand_id: site.brandId, workspace_id: site.workspaceId, email: clean.email, domain: clean.domain, email_class: clean.class };
    const { data: p, error } = await db.from("visitor_people").upsert(row, { onConflict: "brand_id,email" }).select("id").single();
    if (error) throw new Error(error.message);
    personId = p.id as string;
  }
  const { error } = await db.from("visitor_evidence").insert({
    brand_id: site.brandId,
    workspace_id: site.workspaceId,
    session_id: sent.sessionId,
    person_id: personId,
    email: clean.email,
    domain: clean.domain,
    email_class: clean.class,
    user_id: source === "form" ? null : userId,
    source,
    path,
    form: text(b.form, 100) || null,
  });
  if (error) throw new Error(error.message);
  return "ok";
}

const networkFor = async (h: Headers) => {
  const ip = clientIp(h);
  const net = netOf(ip);
  return net ? networkOf(net, ip) : null;
};

// ─────────────── reading ───────────────

export type IdentityData = {
  sessions: { session_id: string; net: string | null; country: string | null }[];
  networks: Network[];
  evidence: Evidence[];
  /** Every person's work domain and network in the brand's last 60 days, for learned networks. */
  known: { net: string | null; personId: string; domain: string | null }[];
};

const chunks = <T,>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

type EvidenceRow = {
  id: string;
  session_id: string;
  person_id: string | null;
  email: string;
  domain: string;
  email_class: Evidence["emailClass"];
  user_id: string | null;
  source: EvidenceSource;
  path: string | null;
  form: string | null;
  at: string;
  revoked_at: string | null;
};
export const toEvidence = (r: EvidenceRow): Evidence => ({
  id: r.id,
  sessionId: r.session_id,
  personId: r.person_id,
  email: r.email,
  domain: r.domain,
  emailClass: r.email_class,
  userId: r.user_id,
  source: r.source,
  path: r.path,
  form: r.form,
  at: r.at,
  revoked: Boolean(r.revoked_at),
});
const EVIDENCE_COLS = "id, session_id, person_id, email, domain, email_class, user_id, source, path, form, at, revoked_at";

/** Identity rows for these visitors, read with the member's own access. Networks come through the server. */
export async function loadIdentity(sb: SupabaseClient, brandId: string, sessionIds: string[]): Promise<IdentityData> {
  const sessions: IdentityData["sessions"] = [];
  const evidence: Evidence[] = [];
  for (const ids of chunks(sessionIds, 150)) {
    const [s, e] = await Promise.all([
      sb.from("visitor_sessions").select("session_id, net, country").eq("brand_id", brandId).in("session_id", ids),
      sb.from("visitor_evidence").select(EVIDENCE_COLS).eq("brand_id", brandId).in("session_id", ids),
    ]);
    if (s.error) throw new Error(s.error.message);
    if (e.error) throw new Error(e.error.message);
    sessions.push(...(s.data as IdentityData["sessions"]));
    evidence.push(...(e.data as EvidenceRow[]).map(toEvidence));
  }

  // Learned networks: work emails seen in the last 60 days, with the network of the visitor who gave them.
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  const { data: k } = await sb.from("visitor_evidence").select("session_id, person_id, domain").eq("brand_id", brandId).eq("email_class", "work").is("revoked_at", null).gte("at", since).limit(5000);
  const knownRows = (k ?? []) as { session_id: string; person_id: string | null; domain: string }[];
  const netOfSession = new Map(sessions.map((s) => [s.session_id, s.net]));
  const missing = [...new Set(knownRows.map((r) => r.session_id).filter((id) => !netOfSession.has(id)))];
  for (const ids of chunks(missing, 150)) {
    const { data } = await sb.from("visitor_sessions").select("session_id, net").eq("brand_id", brandId).in("session_id", ids);
    for (const r of (data ?? []) as { session_id: string; net: string | null }[]) netOfSession.set(r.session_id, r.net);
  }
  const known = knownRows.filter((r) => r.person_id).map((r) => ({ net: netOfSession.get(r.session_id) ?? null, personId: r.person_id!, domain: r.domain }));

  const nets = [...new Set(sessions.map((s) => s.net).filter((n): n is string => Boolean(n)))];
  const networks: Network[] = [];
  const db = adminClient();
  for (const list of chunks(nets, 150)) {
    const { data } = (await db?.from("visitor_networks").select("net, domain, name, kind, confidence, country").in("net", list)) ?? { data: null };
    networks.push(...((data ?? []) as Network[]));
  }
  return { sessions, networks, evidence, known };
}

// ─────────────── retention ───────────────

let retentionDay = "";
/**
 * Once a day: networks of visitors older than 13 months go, revoked evidence goes 12 months after it was revoked,
 * and stale network owners go after 30 days (they're looked up again when needed). People and their evidence stay
 * until someone erases them.
 */
export async function visitorRetention(db: SupabaseClient): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  if (retentionDay === day) return;
  const ago = (days: number) => new Date(Date.now() - days * 864e5).toISOString();
  for (const res of [
    await db.from("visitor_sessions").delete().lt("first_at", ago(396)),
    await db.from("visitor_evidence").delete().lt("revoked_at", ago(365)),
    await db.from("visitor_networks").delete().lt("fetched_at", ago(NETWORK_DAYS)),
  ]) {
    // Before 116 the tables are missing: try again next tick.
    if (res.error) throw new Error(res.error.message);
  }
  retentionDay = day;
}
