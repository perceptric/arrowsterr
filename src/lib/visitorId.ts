// Visitor ID: which company and which person is behind a visitor (docs/visitor-id.md).
// Pure functions, shared by the server, the browser and tests. The rules follow Claritia's identity spec:
// a wrong match costs more than a missing one, so people need proof and guesses are never shown as facts.

import type { Visitor } from "./journey.ts";

export type NetworkKind = "business" | "isp" | "hosting" | "vpn" | "mobile" | "education" | "government" | "unknown";
/** Who owns one network (/24 for IPv4, /48 for IPv6), from the IP data vendor. Company data only. */
export type Network = { net: string; domain: string | null; name: string | null; kind: NetworkKind; confidence: number; country: string | null };

export type EmailClass = "work" | "free" | "role" | "team";
/** How a visitor told us who they are. Signed sign-ins are proven; forms and unsigned calls are what they typed. */
export type EvidenceSource = "form" | "identify" | "identify_signed";
/** One time a visitor showed an email. Written once, never edited, only revoked. */
export type Evidence = {
  id: string;
  sessionId: string;
  personId: string | null;
  email: string;
  domain: string;
  emailClass: EmailClass;
  userId: string | null;
  source: EvidenceSource;
  path: string | null;
  form: string | null;
  at: string;
  revoked: boolean;
};

/**
 * What we know about the person behind one visitor (one Umami visitor: one browser on one site for a month).
 *   none: no proof yet. linked: one person. shared: more than one person used this browser, the latest is shown.
 *   tainted: too many people in a day (a kiosk, a test, a bot), so nobody is shown. team: someone from your own team.
 */
export type MatchState = "none" | "linked" | "shared" | "tainted" | "team";
export type PersonRef = { id: string; email: string; userId: string | null; source: EvidenceSource; at: string; path: string | null; form: string | null };
export type PersonMatch = {
  state: MatchState;
  person: PersonRef | null;
  /** Everyone who showed an email on this browser, oldest first. */
  people: PersonRef[];
  /** A work domain we can trust for the company: the person's, or a role inbox's (sales@acme.com). */
  companyDomain: string | null;
};

export type CompanySource = "email" | "learned" | "network";
export type Company = { domain: string; name: string; source: CompanySource };
export type IdentifiedVisitor = Visitor & { company: Company | null; match: PersonMatch; net: string | null };

const DAY = 864e5;
/** Proof of a person on one browser in one day, past which nobody is shown. */
export const TAINT_PEOPLE = 3;

/** The person behind one browser, from its evidence. Revoked evidence counts for nothing. */
export function personMatch(evidence: Evidence[]): PersonMatch {
  const live = evidence.filter((e) => !e.revoked).sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const none: PersonMatch = { state: "none", person: null, people: [], companyDomain: null };
  if (!live.length) return none;
  if (live.some((e) => e.emailClass === "team")) return { ...none, state: "team" };

  // A role inbox (sales@, info@) names the company, never a person.
  const role = [...live].reverse().find((e) => e.emailClass === "role");
  const personal = live.filter((e) => e.emailClass !== "role" && e.personId);
  const people: PersonRef[] = [];
  for (const e of personal) {
    const ref: PersonRef = { id: e.personId!, email: e.email, userId: e.userId, source: e.source, at: e.at, path: e.path, form: e.form };
    const i = people.findIndex((p) => p.id === ref.id);
    if (i < 0) people.push(ref);
    // The strongest proof for a person wins, then the latest.
    else if (rank(ref.source) >= rank(people[i].source)) people[i] = { ...ref, at: ref.at };
  }
  if (!people.length) return { ...none, companyDomain: role?.domain ?? null };

  // Too many people in 24 hours, or two different unsigned sign-ins: a shared kiosk, someone testing, or a bot.
  const tainted = personal.some((e) => {
    const t = Date.parse(e.at);
    const day = personal.filter((x) => Math.abs(Date.parse(x.at) - t) < DAY);
    const who = new Set(day.map((x) => x.personId));
    const unsigned = new Set(day.filter((x) => x.source === "identify").map((x) => x.personId));
    return who.size >= TAINT_PEOPLE || unsigned.size >= 2;
  });
  if (tainted) return { state: "tainted", person: null, people, companyDomain: role?.domain ?? null };

  const latest = personal[personal.length - 1];
  const person = people.find((p) => p.id === latest.personId)!;
  const own = live.filter((e) => e.personId === person.id).reverse().find((e) => e.emailClass === "work");
  return { state: people.length > 1 ? "shared" : "linked", person, people, companyDomain: own?.domain ?? role?.domain ?? null };
}
const rank = (s: EvidenceSource) => (s === "identify_signed" ? 2 : s === "form" ? 1 : 0);

/** The words for how a person was matched. */
export const SOURCE_LABEL: Record<EvidenceSource, string> = { identify_signed: "Verified", form: "Form", identify: "Unverified" };

/**
 * Networks the brand's own known visitors prove belong to one company: 3 or more people from one work domain,
 * and fewer than 1 in 10 people from anywhere else. They beat the vendor, since they come from first-party proof.
 */
export function learnedNetworks(rows: { net: string | null; personId: string; domain: string | null }[]): Map<string, string> {
  const byNet = new Map<string, Map<string, Set<string>>>();
  for (const r of rows) {
    if (!r.net || !r.domain) continue;
    const d = byNet.get(r.net) ?? new Map<string, Set<string>>();
    d.set(r.domain, (d.get(r.domain) ?? new Set()).add(r.personId));
    byNet.set(r.net, d);
  }
  const out = new Map<string, string>();
  for (const [net, domains] of byNet) {
    const counts = [...domains].map(([domain, people]) => ({ domain, n: people.size })).sort((a, b) => b.n - a.n);
    const total = counts.reduce((s, c) => s + c.n, 0);
    const top = counts[0];
    if (top && top.n >= 3 && (total - top.n) / total < 0.1) out.set(net, top.domain);
  }
  return out;
}

/** Network kinds that can name a company. One coworking space or phone carrier holds many companies, so they never do. */
const COMPANY_KINDS = new Set<NetworkKind>(["business", "education", "government"]);
/** The vendor's confidence a network match needs before we show it. */
export const MIN_CONFIDENCE = 70;

/** "acme-labs.co.uk" → "Acme Labs": a readable name when the vendor gave none. */
export function nameFromDomain(domain: string): string {
  const label = domain.split(".")[0] ?? domain;
  return label
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * A visitor's company, in priority order: the person's work email, a network the brand's own visitors proved,
 * then the vendor's match for a business network at 70+ confidence. Networks marked "Not this company" never count.
 */
export function companyOf(o: { match: PersonMatch; network: Network | null; learned: Map<string, string>; blocked: string[]; names?: Map<string, string> }): Company | null {
  const named = (domain: string) => o.names?.get(domain) ?? (o.network?.domain === domain && o.network.name ? o.network.name : nameFromDomain(domain));
  if (o.match.state !== "team" && o.match.companyDomain) return { domain: o.match.companyDomain, name: named(o.match.companyDomain), source: "email" };
  const n = o.network;
  if (!n || o.blocked.includes(n.net)) return null;
  const learned = o.learned.get(n.net);
  if (learned) return { domain: learned, name: named(learned), source: "learned" };
  if (n.domain && COMPANY_KINDS.has(n.kind) && n.confidence >= MIN_CONFIDENCE) return { domain: n.domain, name: n.name || nameFromDomain(n.domain), source: "network" };
  return null;
}

/** Plain sentences for how we know, shown in the visitor's panel. */
export function explain(v: Pick<IdentifiedVisitor, "company" | "match">, when: (iso: string) => string): { company: string | null; person: string | null } {
  const m = v.match;
  let person: string | null = null;
  const where = (p: PersonRef) => (p.form ? `the ${p.form} form` : "a form") + (p.path ? ` on ${p.path}` : "");
  if (m.state === "team") person = "Someone from your team, so this visitor isn't counted as a buyer.";
  else if (m.state === "tainted") person = `${m.people.length} different people gave an email in this browser within a day, so we don't show anyone. It's usually a shared computer or someone testing a form.`;
  else if (m.person) {
    const p = m.person;
    person =
      p.source === "identify_signed"
        ? `Verified by your site's sign-in on ${when(p.at)}.`
        : p.source === "form"
          ? `They filled in ${where(p)} on ${when(p.at)}.`
          : `Your site named them on ${when(p.at)} without a signature, so treat it as a lead.`;
    if (m.state === "shared") person += ` ${m.people.length} people used this browser. This is the latest.`;
  }
  const c = v.company;
  const company = !c
    ? null
    : c.source === "email"
      ? `From their work email at ${c.domain}.`
      : c.source === "learned"
        ? `From their network. Several of your known visitors from ${c.domain} use it.`
        : `From their network, which belongs to ${c.name}. A network match is a good guess, so check it before reaching out.`;
  return { company, person };
}
