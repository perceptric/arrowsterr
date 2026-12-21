import assert from "node:assert/strict";
import { test } from "node:test";
import { checkIdentify, cleanDomains, cleanEmail, identifyToken, isStrict, netOf, readIpinfo, sessionIdOf } from "../src/lib/visitorCheck.ts";
import { companyOf, explain, learnedNetworks, nameFromDomain, personMatch, type Evidence, type Network } from "../src/lib/visitorId.ts";

let seq = 0;
const ev = (o: Partial<Evidence> & { email: string; at: string }): Evidence => {
  const domain = o.email.split("@")[1];
  return {
    id: String(++seq).padStart(4, "0"),
    sessionId: "s1",
    personId: o.email,
    domain,
    emailClass: "work",
    userId: null,
    source: "form",
    path: "/demo",
    form: null,
    revoked: false,
    ...o,
  };
};
const net = (o: Partial<Network> = {}): Network => ({ net: "8.8.8.0/24", domain: "acme.com", name: "Acme", kind: "business", confidence: 90, country: "US", ...o });

test("emails are cleaned the way providers treat them", () => {
  assert.deepEqual(cleanEmail("  Jane.Doe+news@GoogleMail.com "), { email: "janedoe@gmail.com", domain: "gmail.com", class: "free" });
  assert.deepEqual(cleanEmail("mailto:<Bob+x@Acme.com>"), { email: "bob@acme.com", domain: "acme.com", class: "work" });
  assert.equal((cleanEmail("me-x+y@yahoo.com") as { email: string }).email, "me-x+y@yahoo.com");
  assert.equal((cleanEmail("sales@acme.com") as { class: string }).class, "role");
  assert.equal((cleanEmail("amy@eu.mybrand.io", ["mybrand.io"]) as { class: string }).class, "team");
  assert.deepEqual(cleanEmail("x@mailinator.com"), { rejected: "disposable" });
  for (const bad of ["", "nope", "a@b", "a b@c.com", "a@@b.com", 7]) assert.deepEqual(cleanEmail(bad), { rejected: "invalid" });
});

test("team domains are cleaned and capped", () => {
  assert.deepEqual(cleanDomains(["https://www.Acme.com/about", "@acme.com", "not a domain", "acme.io"]), ["acme.com", "acme.io"]);
  assert.deepEqual(cleanDomains("acme.com"), []);
});

test("a visitor's network is the /24 or /48, and private addresses have none", () => {
  assert.equal(netOf("203.0.113.77"), "203.0.113.0/24");
  assert.equal(netOf("::ffff:203.0.113.77"), "203.0.113.0/24");
  assert.equal(netOf("2001:db8:abcd:12::1"), "2001:db8:abcd::/48");
  assert.equal(netOf("2001:db8::1"), "2001:db8:0::/48");
  for (const p of ["10.1.2.3", "192.168.0.4", "172.20.1.1", "127.0.0.1", "100.64.1.1", "::1", "fd00::1", "fe80::1", "", "garbage", null]) assert.equal(netOf(p), null, String(p));
});

test("IPinfo answers become a kind and a confidence", () => {
  const core = { country: "US", company: { name: "Acme", domain: "acme.com", type: "business" }, asn: { domain: "acme.com", type: "business" }, privacy: {} };
  assert.deepEqual(readIpinfo(core, "1.2.3.0/24"), { net: "1.2.3.0/24", domain: "acme.com", name: "Acme", kind: "business", confidence: 90, country: "US" });
  const broadband = { ...core, asn: { domain: "comcast.net", type: "isp" } };
  assert.equal(readIpinfo(broadband, "n").confidence, 75);
  assert.equal(readIpinfo({ ...core, privacy: { vpn: true } }, "n").kind, "vpn");
  assert.equal(readIpinfo({ ...core, privacy: { hosting: true } }, "n").kind, "hosting");
  const lite = { country_code: "de", as_domain: "telekom.de", as_name: "Deutsche Telekom" };
  assert.deepEqual(readIpinfo(lite, "n"), { net: "n", domain: null, name: null, kind: "unknown", confidence: 0, country: "DE" });
});

test("Umami's visitor id is read from JSON or from its token", () => {
  assert.equal(sessionIdOf(JSON.stringify({ cache: "x", sessionId: "6a8f0c2e-1b2c-4d5e-8f90-123456789abc", visitId: "v" })), "6a8f0c2e-1b2c-4d5e-8f90-123456789abc");
  const payload = Buffer.from(JSON.stringify({ websiteId: "w", sessionId: "0b3c1f8a-aaaa-bbbb-cccc-000000000001" })).toString("base64url");
  assert.equal(sessionIdOf(`eyJhbGciOiJIUzI1NiJ9.${payload}.sig`), "0b3c1f8a-aaaa-bbbb-cccc-000000000001");
  assert.equal(sessionIdOf(JSON.stringify({ cache: `h.${payload}.s` })), "0b3c1f8a-aaaa-bbbb-cccc-000000000001");
  assert.equal(sessionIdOf(""), null);
  assert.equal(sessionIdOf("ok"), null);
  assert.equal(sessionIdOf(JSON.stringify({ sessionId: "../../etc" })), null);
});

test("strict regions need agreement, and an unknown country counts as strict", () => {
  assert.equal(isStrict("de"), true);
  assert.equal(isStrict("GB"), true);
  assert.equal(isStrict("US"), false);
  assert.equal(isStrict(null), true);
});

test("signed sign-ins pass only with the right secret, data and age", () => {
  const now = Date.UTC(2026, 11, 21);
  const iat = now / 1000 - 60;
  const token = identifyToken("s3cret", "web-1", "u_88", "Jane@Acme.com", iat);
  const o = { website: "web-1", userId: "u_88", email: "jane@acme.com", iat, token };
  assert.equal(checkIdentify(["s3cret"], o, now), true);
  assert.equal(checkIdentify(["old", "s3cret"], o, now), true, "a rotated secret still works until it's dropped");
  assert.equal(checkIdentify(["other"], o, now), false);
  assert.equal(checkIdentify(["s3cret"], { ...o, email: "ceo@acme.com" }, now), false);
  assert.equal(checkIdentify(["s3cret"], { ...o, website: "web-2" }, now), false);
  assert.equal(checkIdentify(["s3cret"], o, now + 25 * 3600_000), false, "older than a day");
  assert.equal(checkIdentify(["s3cret"], { ...o, token: "" }, now), false);
});

test("one email on a browser links its person", () => {
  const m = personMatch([ev({ email: "jane@acme.com", at: "2026-12-01T10:00:00Z" })]);
  assert.equal(m.state, "linked");
  assert.equal(m.person?.email, "jane@acme.com");
  assert.equal(m.companyDomain, "acme.com");
  assert.equal(personMatch([]).state, "none");
});

test("a signed sign-in outranks a form for the same person", () => {
  const m = personMatch([
    ev({ email: "jane@acme.com", at: "2026-12-01T10:00:00Z", source: "identify_signed", userId: "u1" }),
    ev({ email: "jane@acme.com", at: "2026-12-01T11:00:00Z", source: "form" }),
  ]);
  assert.equal(m.person?.source, "identify_signed");
  assert.equal(m.people.length, 1);
});

test("two people on one browser: shared, showing the latest", () => {
  const m = personMatch([ev({ email: "jane@acme.com", at: "2026-12-01T10:00:00Z" }), ev({ email: "raj@globex.com", at: "2026-12-05T10:00:00Z" })]);
  assert.equal(m.state, "shared");
  assert.equal(m.person?.email, "raj@globex.com");
  assert.equal(m.companyDomain, "globex.com");
  assert.deepEqual(m.people.map((p) => p.email), ["jane@acme.com", "raj@globex.com"]);
});

test("three people in a day, or two unsigned sign-ins, show nobody", () => {
  const day = ["a@x.com", "b@y.com", "c@z.com"].map((email, i) => ev({ email, at: `2026-12-01T1${i}:00:00Z` }));
  assert.equal(personMatch(day).state, "tainted");
  assert.equal(personMatch(day).person, null);
  const spread = ["a@x.com", "b@y.com", "c@z.com"].map((email, i) => ev({ email, at: `2026-12-0${i * 3 + 1}T10:00:00Z` }));
  assert.equal(personMatch(spread).state, "shared", "three people over a week is a shared browser, not a kiosk");
  const unsigned = ["ceo@acme.com", "cfo@acme.com"].map((email, i) => ev({ email, source: "identify", at: `2026-12-01T1${i}:00:00Z` }));
  assert.equal(personMatch(unsigned).state, "tainted");
});

test("team emails mark the browser as your team, and role inboxes only name the company", () => {
  assert.equal(personMatch([ev({ email: "me@brand.com", emailClass: "team", at: "2026-12-01T10:00:00Z" }), ev({ email: "jane@acme.com", at: "2026-12-02T10:00:00Z" })]).state, "team");
  const role = personMatch([ev({ email: "sales@acme.com", emailClass: "role", personId: null, at: "2026-12-01T10:00:00Z" })]);
  assert.equal(role.state, "none");
  assert.equal(role.companyDomain, "acme.com");
});

test("revoked evidence counts for nothing", () => {
  const m = personMatch([ev({ email: "jane@acme.com", at: "2026-12-01T10:00:00Z", revoked: true })]);
  assert.equal(m.state, "none");
});

test("a free email gives a person but no company", () => {
  const m = personMatch([ev({ email: "jane@gmail.com", emailClass: "free", at: "2026-12-01T10:00:00Z" })]);
  assert.equal(m.state, "linked");
  assert.equal(m.companyDomain, null);
});

test("networks are learned from 3+ known people of one company and few others", () => {
  const rows = [
    { net: "n1", personId: "a", domain: "acme.com" },
    { net: "n1", personId: "b", domain: "acme.com" },
    { net: "n1", personId: "c", domain: "acme.com" },
    { net: "n1", personId: "c", domain: "acme.com" },
    { net: "n2", personId: "a", domain: "acme.com" },
    { net: "n2", personId: "b", domain: "acme.com" },
    { net: "n3", personId: "a", domain: "acme.com" },
    { net: "n3", personId: "b", domain: "acme.com" },
    { net: "n3", personId: "c", domain: "acme.com" },
    { net: "n3", personId: "d", domain: "globex.com" },
    { net: null, personId: "e", domain: "acme.com" },
  ];
  assert.deepEqual([...learnedNetworks(rows)], [["n1", "acme.com"]]);
});

test("the company comes from the work email first, then learned networks, then the vendor", () => {
  const none = personMatch([]);
  const jane = personMatch([ev({ email: "jane@acme.com", at: "2026-12-01T10:00:00Z" })]);
  const empty = new Map<string, string>();
  assert.deepEqual(companyOf({ match: jane, network: net({ domain: "globex.com", name: "Globex" }), learned: empty, blocked: [] }), { domain: "acme.com", name: "Acme", source: "email" });
  assert.deepEqual(companyOf({ match: none, network: net(), learned: new Map([["8.8.8.0/24", "initech.com"]]), blocked: [] }), { domain: "initech.com", name: "Initech", source: "learned" });
  assert.deepEqual(companyOf({ match: none, network: net(), learned: empty, blocked: [] }), { domain: "acme.com", name: "Acme", source: "network" });
  assert.equal(companyOf({ match: none, network: net(), learned: empty, blocked: ["8.8.8.0/24"] }), null, "Not this company");
  assert.equal(companyOf({ match: none, network: net({ confidence: 60 }), learned: empty, blocked: [] }), null, "under 70");
  for (const kind of ["isp", "mobile", "hosting", "vpn", "unknown"] as const) assert.equal(companyOf({ match: none, network: net({ kind }), learned: empty, blocked: [] }), null, kind);
  assert.equal(companyOf({ match: none, network: net({ kind: "education" }), learned: empty, blocked: [] })?.source, "network");
});

test("names and explanations read plainly", () => {
  assert.equal(nameFromDomain("acme-labs.co.uk"), "Acme Labs");
  const match = personMatch([ev({ email: "jane@acme.com", at: "2026-12-01T10:00:00Z", form: "Demo" })]);
  const out = explain({ match, company: { domain: "acme.com", name: "Acme", source: "email" } }, () => "Dec 1");
  assert.equal(out.person, "They filled in the Demo form on /demo on Dec 1.");
  assert.equal(out.company, "From their work email at acme.com.");
});
