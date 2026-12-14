// Domain Research's Pages tab: every ranking page with its real totals (DataForSEO relevant_pages), and the
// fallback to pages built from the loaded keywords. Real data for chatbase.co in the United States, December 2026:
// chatbase-pages.json is the relevant_pages answer (100 of 231 pages), chatbase-keywords.json the saved top 100 keywords.
// DataForSEO and the cache are faked, so nothing here reaches the internet or a database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";

delete process.env.SUPABASE_SECRET_KEY;
delete process.env.DFS_LOGIN;
delete process.env.DFS_PASSWORD;

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { pageKeywords, pageRows, pagesOf, shareOf, siteVisits, MARKETS } = await import("../src/lib/research.ts");
const { domainReport } = await import("../src/lib/domainReport.ts");
const { Spend } = await import("../src/lib/keywords.ts");
const { writeCache, readCache } = await import("../src/lib/cache.ts");
const { savedOnly } = await import("../src/lib/dataforseo.ts");
type Keyword = import("../src/lib/research.ts").Keyword;
type Target = import("../src/lib/keywords.ts").Target;

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/domain/${name}`, import.meta.url), "utf8"));
const answer = fixture("chatbase-pages.json");
const saved = fixture("chatbase-keywords.json") as { keywords: Keyword[]; overview: unknown };
const keywords = saved.keywords;
const US = MARKETS["United States"];

// The home page, as DataForSEO counts it and as the top 100 keywords alone add it up.
const HOME = "https://www.chatbase.co/";
const HOME_VISITS = 2026;
const HOME_KEYWORDS = 169;
const HOME_TOP10 = 65;
const HOME_VISITS_FROM_TOP_KEYWORDS = 1276;
const HOME_TOP_KEYWORDS = 21;
const CHATBASE_SEARCHES = 4400;
// The sign-up page: none of the top 100 keywords lead to it.
const SIGNUP = "https://www.chatbase.co/auth/signup";
const SIGNUP_VISITS = 150;
const SIGNUP_KEYWORDS = 8;
const SIGNUP_TOP10 = 7;
const GPT_52 = "https://www.chatbase.co/blog/gpt-5-2";
const GPT_52_SEARCHES = 8100;
const PAGES_IN_ANSWER = 100;
const PAGES_FROM_KEYWORDS = 37;
const KEYWORD_PAGES_KEPT = 100;
const PAGE_LIMIT = 500;
const JUST_SAVED = 60_000; // ms: a saved result from this test run
const SERVER_ERROR = 50000;

type RawPage = { page_address: string; metrics: { organic: Record<string, number> } };
/** The relevant_pages items as plain page totals, the shape relevantPages returns. */
const all = (answer.tasks[0].result[0].items as RawPage[]).map((i) => {
  const o = i.metrics.organic;
  return { url: i.page_address, traffic: Math.round(o.etv), keywords: o.count, top3: o.pos_1 + o.pos_2_3, top10: o.pos_1 + o.pos_2_3 + o.pos_4_10 };
});
const homeRow = { url: HOME, traffic: HOME_VISITS, keywords: HOME_KEYWORDS, top10: HOME_TOP10, top: "chatbase", volume: CHATBASE_SEARCHES };

test("pageRows gives each page its real totals and its loaded keyword with the most visits", () => {
  const rows = pageRows(all, keywords);
  assert.equal(rows.length, PAGES_IN_ANSWER);
  assert.deepEqual(rows[0], homeRow);
  assert.deepEqual(
    pagesOf(keywords).find((p) => p.url === HOME),
    { url: HOME, keywords: HOME_TOP_KEYWORDS, traffic: HOME_VISITS_FROM_TOP_KEYWORDS, top: "chatbase", volume: CHATBASE_SEARCHES },
  );
});

test("pageRows keeps a page none of the loaded keywords lead to, with no top keyword", () => {
  const rows = pageRows(all, keywords);
  const signup = rows.find((r) => r.url === SIGNUP);
  assert.deepEqual(signup, { url: SIGNUP, traffic: SIGNUP_VISITS, keywords: SIGNUP_KEYWORDS, top10: SIGNUP_TOP10, top: "", volume: null });
  assert.equal(pagesOf(keywords).some((p) => p.url === SIGNUP), false, "the keywords alone miss it");
  const gpt = rows.find((r) => r.url === GPT_52);
  assert.deepEqual([gpt?.top, gpt?.volume], ["gpt 5.2", GPT_52_SEARCHES]);
});

test("pageRows keeps the pages in the order they came", () => {
  assert.deepEqual(pageRows(all, keywords).map((r) => r.url), all.map((p) => p.url));
  const backwards = [...all].reverse();
  assert.deepEqual(pageRows(backwards, keywords).map((r) => r.url), backwards.map((p) => p.url));
});

test("pageRows breaks a tie in visits by searches", () => {
  const TIED = 5;
  const FEWER = 4;
  const SOME = 100;
  const MORE = 900;
  const MOST = 5000;
  const kw = (keyword: string, etv: number, volume: number | null): Keyword => ({ keyword, volume, kd: null, cpc: null, intent: null, trend: [], serp: [], url: HOME, etv });
  const page = [{ url: HOME, traffic: MOST, keywords: TIED, top3: 0, top10: 1 }];
  assert.equal(pageRows(page, [kw("some", TIED, SOME), kw("more", TIED, MORE), kw("fewer visits", FEWER, MOST)])[0].top, "more");
  assert.equal(pageRows(page, [kw("no volume", TIED, null), kw("some", TIED, SOME)])[0].top, "some");
});

test("a page's share is its visits over the site's, with one decimal", () => {
  const SITE_VISITS = 2836; // ov.json: Google's size of chatbase.co
  const HOME_SHARE = 71.4;
  const SIGNUP_SHARE = 5.3;
  const rows = pageRows(all, keywords);
  const total = siteVisits(rows, { traffic: SITE_VISITS });
  assert.equal(total, SITE_VISITS);
  assert.deepEqual([shareOf(HOME_VISITS, total), shareOf(SIGNUP_VISITS, total)], [HOME_SHARE, SIGNUP_SHARE]);
  // With no size from Google, the pages' own visits add up to the whole.
  const sum = rows.reduce((n, r) => n + r.traffic, 0);
  assert.equal(siteVisits(rows, null), sum);
  assert.equal(siteVisits(rows, { traffic: 0 }), sum);
  assert.equal(shareOf(HOME_VISITS, 0), null);
});

test("picked pages go to the Content Plan by their top keyword; pages with none are skipped", () => {
  const rows = pageRows(all, keywords);
  const picked = rows.filter((r) => [HOME, SIGNUP, GPT_52].includes(r.url));
  const out = pageKeywords(picked, keywords);
  assert.deepEqual(out.rows.map((k) => k.keyword), ["chatbase", "gpt 5.2"]);
  assert.equal(out.rows[0], keywords.find((k) => k.keyword === "chatbase"), "the loaded keyword row, with its difficulty and intent");
  assert.equal(out.skipped, 1);
  // A top keyword that is not among the loaded ones gets a row built from the page.
  const SEARCHES = 320;
  const page = { url: "https://www.chatbase.co/blog/x", keywords: 1, traffic: 1, top: "chatbase x", volume: SEARCHES };
  assert.deepEqual(pageKeywords([page], []), {
    rows: [{ keyword: "chatbase x", volume: SEARCHES, kd: null, cpc: null, intent: null, trend: [], serp: [], rank: null, url: page.url, etv: null }],
    skipped: 0,
  });
});

test("a picked page goes to the Content Plan with its own row of its top keyword, when the keyword leads to more than one page", () => {
  const home = keywords.find((k) => k.keyword === "chatbase" && k.url === HOME)!;
  const pricing = { ...home, url: "https://www.chatbase.co/pricing", etv: 1 };
  const page = { url: pricing.url, keywords: 1, traffic: 1, top: "chatbase", volume: CHATBASE_SEARCHES };
  assert.equal(pageKeywords([page], [home, pricing]).rows[0], pricing, "the row for this page, not the first one by name");
  // With no row for this page, the keyword's row for another page still gives its difficulty and intent.
  assert.equal(pageKeywords([page], [home]).rows[0], home);
});

// ---------- domainReport ----------

const calls: { path: string; body: Record<string, unknown> }[] = [];
let pagesReply: () => Promise<Response> = async () => Response.json(answer);
// DataForSEO answers relevant_pages only. Every other part (size, competitors, history) fails, as a missing part may.
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  const path = String(url);
  calls.push({ path, body: JSON.parse(String(init?.body ?? "[{}]"))[0] });
  if (path.includes("relevant_pages")) return pagesReply();
  throw new Error("no network in tests");
}) as typeof fetch;
const pageCalls = () => calls.filter((c) => c.path.includes("relevant_pages"));
const key = (t: Target, part: string) => `dom:${t.scope}:${part}:${US.location}:${US.language}:${t.host}${t.path}`;
/** Save the top 100 keywords the way an earlier lookup would. */
const seed = (t: Target) => writeCache(key(t, "kw"), saved);

test("a whole domain loads every ranking page with its totals, saves them and says so", async () => {
  calls.length = 0;
  const t: Target = { scope: "domain", host: "chatbase.co", path: "" };
  await seed(t);
  const r = await domainReport(t, "United States", false, new Spend());
  assert.equal(r.pagesFrom, "all");
  assert.deepEqual(r.pages, pageRows(all, keywords));
  assert.deepEqual(r.pages[0], homeRow);
  assert.equal(pageCalls().length, 1);
  assert.deepEqual([pageCalls()[0].body.target, pageCalls()[0].body.limit], ["chatbase.co", PAGE_LIMIT]);
  assert.ok(await readCache(key(t, "pages"), JUST_SAVED), "saved under the pages key");
  // Again: read from the saved result, no new call.
  const again = await domainReport(t, "United States", false, new Spend());
  assert.deepEqual(again.pages, r.pages);
  assert.equal(pageCalls().length, 1);
});

test("a subdomain asks for its own host's pages", async () => {
  calls.length = 0;
  const t: Target = { scope: "subdomain", host: "www.chatbase.co", path: "" };
  await seed(t);
  const r = await domainReport(t, "United States", false, new Spend());
  assert.equal(r.pagesFrom, "all");
  assert.equal(pageCalls()[0].body.target, "www.chatbase.co");
});

test("a folder or a single page keeps the pages its loaded keywords rank on", async () => {
  calls.length = 0;
  const targets: Target[] = [
    { scope: "subfolder", host: "www.chatbase.co", path: "/blog/" },
    { scope: "url", host: "www.chatbase.co", path: "/blog/gpt-5-2" },
  ];
  const reports = await Promise.all(
    targets.map(async (t) => {
      await seed(t);
      return domainReport(t, "United States", false, new Spend());
    }),
  );
  reports.forEach((r, i) => {
    assert.equal(r.pagesFrom, "keywords", targets[i].scope);
    assert.deepEqual(r.pages, pagesOf(keywords).slice(0, KEYWORD_PAGES_KEPT), targets[i].scope);
  });
  assert.equal(pageCalls().length, 0, "relevant_pages is never called");
});

test("when the pages call fails, the report falls back to the loaded keywords' pages", async () => {
  calls.length = 0;
  pagesReply = async () => Response.json({ status_code: SERVER_ERROR, status_message: "Internal Error." });
  try {
    const t: Target = { scope: "domain", host: "chatbase.io", path: "" };
    await seed(t);
    const r = await domainReport(t, "United States", false, new Spend());
    assert.equal(pageCalls().length, 1);
    assert.equal(r.pagesFrom, "keywords");
    assert.deepEqual(r.pages, pagesOf(keywords).slice(0, KEYWORD_PAGES_KEPT));
    assert.equal(r.pages.length, PAGES_FROM_KEYWORDS);
    assert.equal(await readCache(key(t, "pages"), JUST_SAVED), undefined, "a failure is not saved");
  } finally {
    pagesReply = async () => Response.json(answer);
  }
});

test("a viewer with only the keywords saved still gets the report, with the keywords' pages", async () => {
  calls.length = 0;
  const t: Target = { scope: "domain", host: "chatbase.net", path: "" };
  await seed(t);
  const { data } = await savedOnly(() => domainReport(t, "United States", false, new Spend()));
  assert.equal(data?.pagesFrom, "keywords");
  assert.equal(data?.pages.length, PAGES_FROM_KEYWORDS);
  assert.equal(calls.length, 0, "nothing paid for");
});
