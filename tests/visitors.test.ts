// Visitors (docs/visitors.md): what counts as a visit, the company behind it, a form fill naming it, the score out of
// 100, and the beacon in the Arrowsterr tag. Every case here is one where a wrong answer would show a wrong company
// or person, or count a visit that shouldn't count.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { AVATARS, avatarOf, buildAccounts, criteriaOf, relatedVisits, scoreOf, stageOf, storyOf, VISIT_CAP, visitCountries, visitDays, visitSources, visitsFrom, type Touch, type Visit } from "../src/lib/visitorAccounts.ts";
import { cleanDomain, cleanPath, hasTag, isBot, isCompanyDomain, Limiter, publicIp, sourceOf, trackerTag } from "../src/lib/visits.ts";
import { VISITS } from "../src/lib/visitsScript.ts";
import { builderOf, siteLook } from "../src/lib/siteLook.ts";

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const server = await import("../src/lib/visitsServer.ts");

const KEY = "0123456789abcdef0123456789abcdef";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const DAY = 86_400_000;

// ─────────────── the site, for setup ───────────────

test("setup names the builder only from signs in the page it serves", () => {
  assert.equal(builderOf(`<html data-wf-page="64f" data-wf-site="64e">`), "webflow");
  assert.equal(builderOf(`<script src="https://cdn.shopify.com/s/files/1/theme.js"></script><img src="/wp-content/themes/old/a.png">`), "shopify");
  assert.equal(builderOf(`<meta name="generator" content="Framer 2f1">`), "framer");
  assert.equal(builderOf(`<link href="https://static.parastorage.com/a.css">`), "wix");
  assert.equal(builderOf(`<!-- This is Squarespace. -->`), "squarespace");
  assert.equal(builderOf(`<link rel="stylesheet" href="/wp-content/themes/acme/style.css">`), "wordpress");
  assert.equal(builderOf(`<meta content="Wix.com Website Builder" name="generator">`), "wix");
  // Framer's own site shows Shopify files; the maker it names wins.
  assert.equal(builderOf(`<meta name="generator" content="Framer 2f1"><script src="https://cdn.shopify.com/a.js"></script>`), "framer");
  assert.equal(builderOf(`<img src="https://cdn.shopify.com/logo.png">`), null);
  // A page that only writes about a builder isn't built with it.
  assert.equal(builderOf(`<p>Works with WordPress, Shopify, Webflow, Framer and Wix.</p>`), null);
  // Tag Manager is the way in when the builder is unknown, and never beats a known one.
  const gtm = `<script src="https://www.googletagmanager.com/gtm.js?id=GTM-ABCD123"></script>`;
  assert.equal(builderOf(gtm), "gtm");
  assert.equal(builderOf(`<html data-wf-site="64e">${gtm}`), "webflow");
});

test("setup reads the site's name, and leaves it out when the title is a sentence", () => {
  const at = "https://acme.com/";
  assert.equal(siteLook(`<head><title>Home</title><meta property="og:site_name" content="Acme"></head>`, at).name, "Acme");
  assert.equal(siteLook(`<head><title>Acme | Invoices for small teams</title></head>`, at).name, "Acme");
  assert.equal(siteLook(`<head><title>The invoicing tool that small teams everywhere love to use</title></head>`, at).name, "");
  assert.deepEqual(siteLook("", at), { name: "", builder: null });
});

// ─────────────── what counts ───────────────

test("paths lose their query, hash and anything with an email in it", () => {
  assert.equal(cleanPath("/pricing?email=jane@acme.com#top"), "/pricing");
  assert.equal(cleanPath("https://acme.com/blog//post/"), "/blog/post");
  assert.equal(cleanPath("/u/jane@acme.com"), null);
  assert.equal(cleanPath("pricing"), null);
  assert.equal(cleanDomain("https://www.Acme.com/pricing"), "acme.com");
  assert.equal(cleanDomain("localhost"), "");
});

test("bots, private addresses, clouds and the site itself never count as a company", () => {
  assert.ok(isBot("Googlebot/2.1 (+http://www.google.com/bot.html)"));
  assert.ok(isBot("curl/8.4.0"));
  assert.ok(!isBot(UA));
  assert.equal(publicIp("10.0.0.4"), null);
  assert.equal(publicIp("100.64.1.1"), null);
  assert.equal(publicIp("2001:db8::1"), null);
  assert.equal(publicIp("203.0.113.9"), "203.0.113.9");
  assert.ok(!isCompanyDomain("comcast.net"));
  assert.ok(!isCompanyDomain("ec2.amazonaws.com"));
  assert.ok(!isCompanyDomain("acme.com", "acme.com"));
  assert.ok(!isCompanyDomain("eu.acme.com", "www.acme.com"));
  assert.ok(isCompanyDomain("northwind.io", "acme.com"));
});

test("sources: paid and email tags first, then the referrer, with AI from aiSources", () => {
  assert.equal(sourceOf({ referrer: "chatgpt.com", site: "acme.com" }), "AI");
  assert.equal(sourceOf({ referrer: "perplexity.ai", site: "acme.com" }), "AI");
  assert.equal(sourceOf({ referrer: "google.co.uk", site: "acme.com" }), "Search");
  assert.equal(sourceOf({ referrer: "google.com", site: "acme.com", paid: true }), "Ads");
  assert.equal(sourceOf({ referrer: null, site: "acme.com", utmMedium: "email" }), "Email");
  assert.equal(sourceOf({ referrer: "blog.acme.com", site: "acme.com" }), "Direct");
  assert.equal(sourceOf({ referrer: "lnkd.in", site: "acme.com" }), "LinkedIn");
  assert.equal(sourceOf({ referrer: "somewhere.org", site: "acme.com" }), "Referral");
});

test("the limiter caps each id per window", () => {
  const l = new Limiter(2, 1000);
  assert.ok(l.take("a", 0));
  assert.ok(l.take("a", 10));
  assert.ok(!l.take("a", 20));
  assert.ok(l.take("b", 20));
  assert.ok(l.take("a", 1000));
});

test("the tag carries the key, and the check finds only this key", () => {
  const tag = trackerTag("https://app.arrowsterr.com", { websiteId: "w-1", domain: "acme.com", siteKey: KEY });
  assert.match(tag, /data-website-id="w-1"/);
  assert.match(tag, new RegExp(`data-site="${KEY}"`));
  assert.ok(hasTag(`<head>${tag}</head>`, KEY));
  assert.ok(!hasTag(`<head>${tag}</head>`, "f".repeat(32)));
  assert.ok(!hasTag(`<div data-site="${KEY}"></div>`, KEY));
  assert.doesNotMatch(trackerTag("https://x.com", { siteKey: KEY }), /data-website-id/);
});

// ─────────────── form fills ───────────────

test("a fill keeps real emails, drops throwaway inboxes, and names a company only from a work email", () => {
  const work = server.cleanFill({ email: " Jane@Northwind.io ", name: "Jane Doe", page: "/demo?x=1" }, "acme.com");
  assert.deepEqual(work, { email: "jane@northwind.io", name: "Jane Doe", page: "/demo", company: { domain: "northwind.io", name: "Northwind" } });
  assert.equal(server.cleanFill({ email: "jane@gmail.com" }, "acme.com")?.company, null);
  assert.equal(server.cleanFill({ email: "me@mailinator.com" }, "acme.com"), null);
  assert.equal(server.cleanFill({ email: "not an email" }, "acme.com"), null);
  assert.equal(server.cleanFill({ email: "sam@acme.com" }, "acme.com")?.company, null, "your own team isn't a visiting company");
  assert.equal(server.cleanFill({ email: "a@b.io", name: "x@y.com" }, "acme.com")?.name, "", "an email typed as a name isn't a name");
});

// ─────────────── the server ───────────────

type Call = { fn: string; args: Record<string, unknown> };
function db(opts: { cache?: Record<string, { domain: string | null; name: string | null; checked_at: string }>; lookupsLeft?: number } = {}) {
  const calls: Call[] = [];
  const cache = { ...(opts.cache ?? {}) };
  let left = opts.lookupsLeft ?? 100;
  const site = { brand_id: "b-1", workspace_id: "w-1", domain: "acme.com" };
  const fake = {
    calls,
    cache,
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args });
      if (fn === "visitor_site_of") return Promise.resolve({ data: args.p_key === KEY ? site : null, error: null });
      if (fn === "site_lookup_take") return Promise.resolve({ data: left-- > 0, error: null });
      if (fn === "site_ip_remember") {
        cache[String(args.p_hash)] = { domain: args.p_domain as string | null, name: args.p_name as string | null, checked_at: new Date().toISOString() };
        return Promise.resolve({ data: null, error: null });
      }
      if (fn === "site_visit_fill") return Promise.resolve({ data: true, error: null });
      return Promise.resolve({ data: true, error: null });
    },
    from() {
      let hash = "";
      const q = {
        select: () => q,
        eq: (_c: string, v: string) => ((hash = v), q),
        maybeSingle: () => Promise.resolve({ data: cache[hash] ?? null, error: null }),
      };
      return q;
    },
  };
  return fake;
}
const view = (o: Partial<Parameters<typeof server.recordView>[1]> = {}) => ({
  key: KEY,
  host: "www.acme.com",
  ip: "203.0.113.9",
  ua: UA,
  path: "/pricing",
  referrer: "chatgpt.com",
  utmSource: null,
  utmMedium: null,
  paid: false,
  country: "DE",
  city: null,
  ...o,
});
const added = (d: ReturnType<typeof db>) => d.calls.filter((c) => c.fn === "site_visit_add").map((c) => c.args);

test("a view from another key or another site is dropped", async () => {
  server.forgetSites();
  const d = db();
  assert.equal(await server.recordView(d as never, view({ key: "f".repeat(32) }), { moltsetsKey: null }), "no_key");
  assert.equal(await server.recordView(d as never, view({ host: "evil.com" }), { moltsetsKey: null }), "wrong_host");
  assert.equal(await server.recordView(d as never, view({ host: "notacme.com" }), { moltsetsKey: null }), "wrong_host");
  assert.equal(added(d).length, 0);
});

test("one company holding most of a network names the visit; a split network stays unknown", async () => {
  server.forgetSites();
  const d = db();
  let asked = 0;
  const lookup = async () => (asked++, [{ domain: "northwind.io", name: "Northwind Labs", share: 0.8 }]);
  assert.equal(await server.recordView(d as never, view(), { moltsetsKey: "k", lookup, secret: "s" }), "recorded");
  const [first] = added(d);
  assert.equal(first.p_company_domain, "northwind.io");
  assert.equal(first.p_company_name, "Northwind Labs");
  assert.equal(first.p_source, "AI");
  assert.match(String(first.p_visitor), /^[0-9a-f]{32}$/);
  // The same network again comes from the cache, with no new lookup.
  await server.recordView(d as never, view({ path: "/demo" }), { moltsetsKey: "k", lookup, secret: "s" });
  assert.equal(asked, 1);
  assert.equal(added(d)[1].p_company_domain, "northwind.io");
  assert.ok(!JSON.stringify(d.cache).includes("203.0.113.9"), "the address is never kept");

  const split = db();
  await server.recordView(split as never, view(), { moltsetsKey: "k", secret: "s", lookup: async () => [{ domain: "a.io", name: "A", share: 0.4 }, { domain: "b.io", name: "B", share: 0.35 }] });
  assert.equal(added(split)[0].p_company_domain, null);
});

test("past the monthly cap, or when the lookup fails, the visit still counts with no company", async () => {
  server.forgetSites();
  const capped = db({ lookupsLeft: 0 });
  let asked = 0;
  await server.recordView(capped as never, view(), { moltsetsKey: "k", secret: "s", lookup: async () => (asked++, []) });
  assert.equal(asked, 0);
  assert.equal(added(capped).length, 1);
  assert.equal(added(capped)[0].p_company_domain, null);

  const broken = db();
  await server.recordView(broken as never, view(), { moltsetsKey: "k", secret: "s", lookup: async () => Promise.reject(new Error("down")) });
  assert.equal(added(broken)[0].p_company_domain, null);
});

test("the same browser is a new visitor on a new day", async () => {
  server.forgetSites();
  const d = db();
  await server.recordView(d as never, view(), { moltsetsKey: null, secret: "s", now: Date.UTC(2026, 11, 1, 10) });
  await server.recordView(d as never, view(), { moltsetsKey: null, secret: "s", now: Date.UTC(2026, 11, 1, 22) });
  await server.recordView(d as never, view(), { moltsetsKey: null, secret: "s", now: Date.UTC(2026, 11, 2, 9) });
  const [a, b, c] = added(d).map((x) => x.p_visitor);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test("a fill names today's visit only with a clean email", async () => {
  server.forgetSites();
  const d = db();
  const seen = { key: KEY, host: "acme.com", ip: "203.0.113.9", ua: UA };
  assert.equal(await server.recordFill(d as never, { ...seen, email: "jane@northwind.io", name: "Jane", page: "/demo" }, { secret: "s" }), true);
  assert.equal(await server.recordFill(d as never, { ...seen, email: "x@mailinator.com", name: "", page: "/" }, { secret: "s" }), false);
  assert.equal(await server.recordFill(d as never, { ...seen, host: "evil.com", email: "jane@northwind.io", name: "", page: "/" }, { secret: "s" }), false);
  const fills = d.calls.filter((c) => c.fn === "site_visit_fill");
  assert.equal(fills.length, 1);
  assert.equal(fills[0].args.p_email, "jane@northwind.io");
  assert.equal(fills[0].args.p_company_domain, "northwind.io");
});

test("MoltSets: retried on a 5xx, then read biggest share first", async () => {
  let n = 0;
  const f = (async () => {
    n++;
    if (n === 1) return new Response("{}", { status: 503 });
    return Response.json({ status: "ok", results: { companies: [{ domain: "https://www.small.io/", name: "Small", percentage: 0.2 }, { domain: "big.com", name: "Big", percentage: 0.7 }] } });
  }) as typeof fetch;
  const list = await server.ipToCompany("203.0.113.9", "k", f, async () => {});
  assert.equal(n, 2);
  assert.deepEqual(list.map((c) => c.domain), ["big.com", "small.io"]);
  await assert.rejects(server.ipToCompany("203.0.113.9", "k", (async () => Response.json({ error: { code: "rate" } }, { status: 429 })) as typeof fetch, async () => {}));
});

// ─────────────── accounts and the score ───────────────

const T0 = Date.UTC(2026, 11, 10, 12);
const row = (id: string, o: Record<string, unknown> = {}) => ({
  id,
  first_seen: new Date(T0).toISOString(),
  last_seen: new Date(T0 + 60_000).toISOString(),
  company_domain: "northwind.io",
  company_name: "Northwind",
  country: "DE",
  city: "Berlin",
  source: "Direct",
  referrer: null,
  pages: [{ p: "/", t: T0 }],
  active_ms: 65_000,
  ...o,
});

test("rows read into visits; a person only from their own fill", () => {
  const [v] = visitsFrom([row("1", { person_email: "jane@northwind.io", person_name: "", form_page: "/demo", filled_at: new Date(T0).toISOString() }), { id: "" }]);
  assert.equal(v.person?.name, "jane");
  assert.equal(v.active, 65);
  assert.equal(visitsFrom([row("2")])[0].person, null);
  assert.equal(visitsFrom([row("3", { source: "Nope" })])[0].source, "Direct");
});

test("the score's reasons add up to it, and a demo form counts most", () => {
  const touches: Touch[] = [
    { id: "a", at: T0, kind: "visit", who: null, source: "AI", pages: ["/", "/pricing", "/blog/x"], visitId: "a" },
    { id: "b", at: T0 + DAY, kind: "visit", who: "Jane", source: "Direct", pages: ["/demo"], visitId: "b" },
    { id: "c", at: T0 + DAY, kind: "form", who: "Jane", page: "/demo", visitId: "b" },
  ];
  const s = scoreOf(touches, T0 + DAY);
  assert.equal(s.reasons.reduce((n, r) => n + r.points, 0), s.score);
  assert.equal(s.reasons[0].rule, "demoForm");
  assert.ok(s.reasons.some((r) => r.rule === "return"));
  assert.ok(s.reasons.some((r) => r.rule === "ai"));
  assert.equal(stageOf(s.score), s.score >= 60 ? "Ready to buy" : s.score >= 30 ? "Engaged" : "Aware");
  // Four weeks later the same touches are worth a quarter.
  assert.ok(scoreOf(touches, T0 + DAY + 28 * DAY).score < s.score / 3);
  // Every rule shows, the met ones first.
  const all = criteriaOf(s.reasons);
  assert.equal(all.length, 9);
  assert.equal(all[0].rule, "demoForm");
});

test("accounts group a company's visits, count people once, and leave unknown visits out", () => {
  const visits: Visit[] = visitsFrom([
    row("1", { pages: [{ p: "/pricing", t: T0 }] }),
    row("2", { first_seen: new Date(T0 + DAY).toISOString(), last_seen: new Date(T0 + DAY).toISOString(), person_email: "jane@northwind.io", person_name: "Jane", form_page: "/contact", filled_at: new Date(T0 + DAY).toISOString() }),
    row("3", { company_domain: null, company_name: null }),
  ]);
  const [a, ...rest] = buildAccounts(visits, T0 + DAY);
  assert.equal(rest.length, 0);
  assert.equal(a.domain, "northwind.io");
  assert.equal(a.visits, 2);
  assert.deepEqual(a.people, [{ name: "Jane", email: "jane@northwind.io" }]);
  assert.equal(a.unnamed, 1);
  assert.equal(a.leadFrom?.id, "2");
  assert.ok(a.milestones.some((m) => m.label === "Became known"));
  assert.equal(relatedVisits(visits.find((v) => v.id === "1")!, visits).map((v) => v.id).join(), "2");
  assert.equal(storyOf(visits.find((v) => v.id === "2")!), "Came straight to the site, read 1 page over 1m 05s, then filled the form on Contact.");
});

// ─────────────── the beacon ───────────────

type Sent = { url: string; body: Record<string, unknown> };
async function page(o: { html?: string; gpc?: boolean; off?: boolean } = {}) {
  const { document } = parseHTML(
    `<html><head><script src="https://app.arrowsterr.com/t/script.js" ${o.html === undefined ? `data-site="${KEY}"` : ""}></script></head><body>${o.html ?? ""}
    <form id="f"><input name="first_name" value="Jane"><input name="last_name" value="Doe"><input type="email" name="work-email" value="jane@northwind.io"></form>
    <form id="p"><input type="email" value="sam@acme.com"><input type="password" value="x"></form>
    <form id="i" data-arrowsterr-ignore><input type="email" value="kim@acme.com"></form></body></html>`,
  );
  const blobs: Promise<Sent>[] = [];
  const store = new Map<string, string>(o.off ? [["_aw_off", "1"]] : []);
  const win = Object.assign(new EventTarget(), {}) as EventTarget & Record<string, unknown>;
  const nav = { globalPrivacyControl: !!o.gpc, sendBeacon: (url: string, b: Blob) => (blobs.push(b.text().then((t) => ({ url, body: JSON.parse(t) }))), true) };
  const run = new Function("window", "document", "navigator", "location", "history", "localStorage", VISITS);
  run(win, document, nav, { pathname: "/pricing", search: "?utm_source=newsletter" }, { pushState() {}, replaceState() {} }, { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  return { document, win, sent: () => Promise.all(blobs) };
}

test("the beacon sends a view to the site's key", async () => {
  const p = await page();
  const [first] = await p.sent();
  assert.equal(first.url, `https://app.arrowsterr.com/api/visits/${KEY}`);
  assert.equal(first.body.k, "view");
  assert.equal(first.body.p, "/pricing");
  assert.equal(first.body.us, "newsletter");
});

test("the beacon reads a form's email and name, and skips password and opted-out forms", async () => {
  const p = await page();
  for (const id of ["f", "p", "i"]) p.document.getElementById(id)!.dispatchEvent(new p.document.defaultView.Event("submit", { bubbles: true }));
  const fills = (await p.sent()).filter((s) => s.body.k === "fill");
  assert.deepEqual(fills.map((s) => s.body), [{ k: "fill", e: "jane@northwind.io", n: "Jane Doe", p: "/pricing" }]);
});

test("no key, Global Privacy Control or consent(false) sends nothing", async () => {
  assert.equal((await (await page({ html: "" })).sent()).length, 0);
  assert.equal((await (await page({ gpc: true })).sent()).length, 0);
  assert.equal((await (await page({ off: true })).sent()).length, 0);
  const p = await page();
  (p.win.Arrowsterr as { consent: (y: boolean) => void }).consent(false);
  p.document.getElementById("f")!.dispatchEvent(new p.document.defaultView.Event("submit", { bubbles: true }));
  assert.equal((await p.sent()).filter((s) => s.body.k === "fill").length, 0);
});

test("a person's avatar comes from their email and stays the same", () => {
  const a = avatarOf("Jane@Stripe.com");
  assert.equal(a, avatarOf(" jane@stripe.com "));
  assert.match(a, /^\/avatars\/notionists-\d+\.svg$/);
  const used = new Set(Array.from({ length: 200 }, (_, i) => avatarOf(`person${i}@acme.com`)));
  assert.ok(used.size > AVATARS / 2, "spreads people across the set");
  for (const src of used) {
    const n = Number(src.match(/(\d+)\.svg$/)![1]);
    assert.ok(n >= 1 && n <= AVATARS);
  }
});

// ─────────────── the overview ───────────────

test("the overview counts every day, country and source, and starts at a whole day when the list was cut off", () => {
  const now = Date.UTC(2026, 5, 30, 12);
  const v = (daysAgo: number, source: Visit["source"], referrer: string, country: string) => ({ at: now - daysAgo * DAY, source, referrer, country });
  const list = [v(0, "AI", "chatgpt.com", "us"), v(0, "Direct", "", "US"), v(29, "Search", "google.com", "DE"), v(30, "Search", "google.com", "")];
  const days = visitDays(list, now);
  assert.equal(days.length, 30);
  assert.deepEqual([days[0].visits, days[0].ai, days[1].visits, days[29].visits, days[29].ai], [1, 0, 0, 2, 1]);
  assert.deepEqual(visitCountries(list), [{ code: "US", visits: 2 }, { code: "DE", visits: 1 }]);
  assert.deepEqual(visitSources(list).map((s) => [s.name, s.visits]), [["Google", 2], ["ChatGPT", 1], ["Direct", 1]]);
  const full = Array.from({ length: VISIT_CAP }, (_, i) => v(i % 5, "Direct", "", "US"));
  assert.equal(visitDays(full, now).length, 4);
});
