// Visitor ID checks that run on the server (docs/visitor-id.md): cleaning emails, finding a visitor's network,
// reading the IP vendor's answer, checking signed sign-ins and reading Umami's visitor id. No database here,
// so tests can run it directly.

import { createHmac, timingSafeEqual } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { domainToASCII } from "node:url";
import DISPOSABLE_LIST from "disposable-email-domains/index.json" with { type: "json" };
import FREE_LIST from "free-email-domains";
import type { EmailClass, Network, NetworkKind } from "./visitorId.ts";

const FREE = new Set<string>(FREE_LIST as string[]);
const DISPOSABLE = new Set<string>(DISPOSABLE_LIST as string[]);
const ROLE = new Set("sales info hello contact team support admin billing marketing office hr jobs careers press noreply no-reply accounts finance".split(" "));
// Provider rules: drop +tags everywhere but Yahoo (where -tags are separate inboxes), drop dots for Gmail, map alias domains.
const DOMAIN_MAP: Record<string, string> = { "googlemail.com": "gmail.com", "me.com": "icloud.com", "mac.com": "icloud.com", "protonmail.com": "proton.me" };
const NO_PLUS = new Set(["yahoo.com", "yahoo.co.uk", "yahoo.co.jp", "ymail.com", "rocketmail.com"]);

export type CleanEmail = { email: string; domain: string; class: EmailClass };

/** One email, cleaned for matching, or why it was dropped. Team domains mark your own people. */
export function cleanEmail(raw: unknown, teamDomains: string[] = []): CleanEmail | { rejected: "invalid" | "disposable" } {
  if (typeof raw !== "string") return { rejected: "invalid" };
  const s = raw.trim().replace(/^mailto:/i, "").replace(/^[<"']+|[>"']+$/g, "").trim().toLowerCase();
  if (s.length > 254 || /\s/.test(s)) return { rejected: "invalid" };
  const at = s.lastIndexOf("@");
  if (at < 1 || s.indexOf("@") !== at) return { rejected: "invalid" };
  let local = s.slice(0, at);
  let domain = domainToASCII(s.slice(at + 1).replace(/\.$/, ""));
  if (!domain || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) || local.length > 64) return { rejected: "invalid" };
  domain = DOMAIN_MAP[domain] ?? domain;
  if (!NO_PLUS.has(domain)) local = local.split("+")[0];
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  if (!local) return { rejected: "invalid" };
  if (DISPOSABLE.has(domain)) return { rejected: "disposable" };
  const under = (d: string) => domain === d || domain.endsWith(`.${d}`);
  const cls: EmailClass = teamDomains.some(under) ? "team" : ROLE.has(local) ? "role" : FREE.has(domain) ? "free" : "work";
  return { email: `${local}@${domain}`, domain, class: cls };
}

/** Team domains as typed in settings: lowercase, no scheme, no www. or @, no duplicates. Bad entries dropped. */
export function cleanDomains(list: unknown): string[] {
  const out: string[] = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const d = String(raw).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^@/, "").replace(/^www\./, "").split("/")[0];
    if (/^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d) && !out.includes(d)) out.push(d);
  }
  return out.slice(0, 20);
}

function expandV6(ip: string): number[] | null {
  const [head, tail = null, extra] = ip.split("::");
  if (extra !== undefined) return null;
  const part = (s: string) => (s ? s.split(":") : []);
  const h = part(head);
  const t = tail === null ? [] : part(tail);
  const fill = tail === null ? 0 : 8 - h.length - t.length;
  const groups = [...h, ...Array(Math.max(0, fill)).fill("0"), ...t].map((g) => parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

/**
 * The visitor's network: the /24 for IPv4 and the /48 for IPv6, which is what companies own and what we cache by.
 * Private and reserved addresses have none. The full address is never kept.
 */
export function netOf(raw: string | null | undefined): string | null {
  let ip = (raw ?? "").trim().replace(/^\[|\]$/g, "");
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)) ip = ip.slice(7);
  if (isIPv4(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return null;
    return `${a}.${b}.${c}.0/24`;
  }
  if (isIPv6(ip)) {
    const g = expandV6(ip.split("%")[0]);
    if (!g || (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || g.slice(0, 7).every((x) => x === 0) || (g[0] & 0xff00) === 0xff00) return null;
    return `${g.slice(0, 3).map((x) => x.toString(16)).join(":")}::/48`;
  }
  return null;
}

/** The visitor's address from the request, as the proxy in front of the app passed it on. */
export function clientIp(h: Headers): string {
  return (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || h.get("x-real-ip") || "";
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Reads an IPinfo answer (the core API with company data, or the free Lite API with the network owner only) as a
 * network kind and confidence. Ported from Claritia's src/lib/company/ipinfo.ts.
 *   confidence 90: the company's domain is also the network owner's. 75: a business on an ISP line. 60: otherwise.
 */
export function readIpinfo(r: any, net: string): Network {
  const company = r?.company ?? null;
  const asn = typeof r?.asn === "object" && r.asn ? r.asn : { domain: r?.as_domain ?? null, name: r?.as_name ?? null, type: null };
  const privacy = r?.privacy ?? {};
  const ctype = String(company?.type ?? "").toLowerCase();
  const atype = String(asn?.type ?? "").toLowerCase();
  let kind: NetworkKind = "unknown";
  if (privacy.vpn || privacy.proxy || privacy.relay || privacy.tor) kind = "vpn";
  else if (privacy.hosting || atype === "hosting" || ctype === "hosting") kind = "hosting";
  else if (r?.carrier || ctype === "mobile") kind = "mobile";
  else if (ctype === "education" || atype === "education") kind = "education";
  else if (ctype === "government" || atype === "government") kind = "government";
  else if (ctype === "business") kind = "business";
  else if (atype === "isp" || ctype === "isp") kind = "isp";
  else if (atype === "business") kind = "business";
  const domain = company?.domain ? String(company.domain).toLowerCase() : null;
  const asnDomain = asn?.domain ? String(asn.domain).toLowerCase() : null;
  let confidence = 60;
  if (domain && asnDomain && domain === asnDomain) confidence = 90;
  else if (ctype === "business" && atype === "isp") confidence = 75;
  if (!domain) confidence = 0;
  const country = String(r?.country_code ?? r?.country ?? "").toUpperCase();
  return { net, domain, name: company?.name ? String(company.name).slice(0, 120) : null, kind, confidence, country: /^[A-Z]{2}$/.test(country) ? country : null };
}

/**
 * Umami's id for the visitor, from its answer to an event. Newer Umami answers JSON with `sessionId`; older Umami
 * answers a signed token whose middle part holds it. We only read it, since the answer came straight from Umami.
 */
export function sessionIdOf(text: string): string | null {
  const ok = (v: unknown) => (typeof v === "string" && /^[\w-]{8,64}$/.test(v) ? v : null);
  const t = text.trim();
  try {
    const j = JSON.parse(t);
    if (j && typeof j === "object") return ok(j.sessionId) ?? (typeof j.cache === "string" ? sessionIdOf(j.cache) : null);
  } catch {
    // Not JSON: a token.
  }
  const mid = t.split(".")[1];
  if (!mid) return null;
  try {
    const p = JSON.parse(Buffer.from(mid, "base64url").toString("utf8"));
    return ok(p?.sessionId) ?? ok(p?.session_id);
  } catch {
    return null;
  }
}

// EU and EEA countries, the UK and Switzerland: people there must agree before a site links visits to them.
const STRICT = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO GB CH".split(" "));
/** True when the visitor must agree first. An unknown country counts as strict: when rules disagree, the stricter wins. */
export const isStrict = (country: string | null | undefined) => !country || STRICT.has(country.toUpperCase());

/** The signature a site's server makes at sign-in, so we can trust `arrowsterr("identify", ...)`. */
export function identifyToken(secret: string, website: string, userId: string, email: string, iat: number): string {
  return createHmac("sha256", secret).update(`v1|${website}|${userId}|${email.trim().toLowerCase()}|${iat}`).digest("base64url");
}

/** Checks a signed sign-in in constant time. It must be under 24 hours old. Any of the secrets may have signed it. */
export function checkIdentify(secrets: string[], o: { website: string; userId: string; email: string; iat: number; token: string }, now = Date.now()): boolean {
  if (!o.token || !Number.isFinite(o.iat)) return false;
  const age = now / 1000 - o.iat;
  if (age > 86400 || age < -300) return false;
  const got = Buffer.from(o.token);
  return secrets.some((s) => {
    const want = Buffer.from(identifyToken(s, o.website, o.userId, o.email, o.iat));
    return want.length === got.length && timingSafeEqual(want, got);
  });
}
