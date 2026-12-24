import test from "node:test";
import assert from "node:assert/strict";
import { addRun, buildGraph, foldDone, newFold, resolveRivals, type GraphInput } from "../src/lib/graph.ts";
import { brandBrief, changed, find, loadGraph, look, missing, resolve, trace } from "../src/lib/graphQuery.ts";
import type { Chat } from "../src/lib/chats.ts";

const chat = (prompt: string, brands: [string, string?][], urls: string[], engine = "chatgpt"): Chat =>
  ({ engine, prompt, text: "An answer", sources: urls.map((url) => ({ url, title: null, domain: new URL(url).hostname.replace(/^www\./, "") })), brands: brands.map(([name, domain], i) => ({ name, position: i + 1, sentiment: "neutral", domain })), error: null }) as unknown as Chat;

const P1 = "best crm for startups";
const P2 = "how to track deals";
function input(over: Partial<GraphInput> = {}): GraphInput {
  const fold = newFold();
  addRun(fold, "2026-11-01T06:00:00Z", [chat(P1, [["HubSpot", "hubspot.com"], ["Acme"]], ["https://www.hubspot.com/crm/", "https://acme.com/crm"]), chat(P2, [["HubSpot Inc.", "hubspot.com"]], ["https://hubspot.com/deals?utm_source=x"])]);
  addRun(fold, "2026-12-10T06:00:00Z", [chat(P1, [["HubSpot"], ["Tallo", "tallo.io"]], ["https://hubspot.com/crm"], "gemini"), chat("a prompt no longer tracked", [["Gone", "gone.com"]], [])]);
  return {
    brand: { id: "b1", name: "Acme", domain: "acme.com", url: "https://acme.com", topics: [{ name: "CRM", prompts: ["Best CRM for startups", "How to track deals"] }] },
    products: null,
    buyers: ["Founders"],
    rivals: [{ name: "HubSpot", domain: "hubspot.com" }],
    answers: foldDone(fold),
    shopPrompts: [],
    catalog: [{ id: "p1", title: "Acme Pipeline", aliases: [], url: "https://acme.com/pipeline", type: null }],
    cards: [],
    searches: [{ query: "crm startups", page: "/crm", impressions: 900 }],
    titles: [{ page: "/crm", title: "The Acme CRM" }],
    pieces: [{ id: "i1", keyword: "hubspot alternatives", secondary: ["crm startups"], title: null, action: "create", prompt: null, urls: ["https://acme.com/blog/hubspot-alternatives"], updates: null }],
    knowledge: [{ id: "k1", name: "Tallo battlecard", source: "", shared: false }],
    automations: [],
    reports: [],
    connections: [],
    ...over,
  };
}
const graph = (over?: Partial<GraphInput>) => loadGraph(buildGraph(input(over)));

test("one company written two ways is one competitor, by its website", () => {
  const g = graph();
  const hub = [...g.things.values()].filter((t) => t.kind === "competitor" && /hubspot/i.test(t.name));
  assert.equal(hub.length, 1);
  assert.equal(hub[0].key, "competitor:hubspot.com");
  assert.ok(hub[0].aliases.includes("HubSpot Inc."));
});

test("two companies with one name stay two, and a bare mention is marked unsure", () => {
  const who = resolveRivals([{ name: "Mercury", domain: "mercury.com", n: 5 }, { name: "Mercury", domain: "mercuryinsurance.com", n: 4 }], []);
  assert.notEqual(who("Mercury", "mercury.com").key, who("Mercury", "mercuryinsurance.com").key);
  assert.deepEqual([who("Mercury", null).unsure, who("Mercury", null).domain], [true, null]);
});

test("a bare name goes to the listed competitor, or the site it nearly always comes with", () => {
  const seen = [{ name: "Mercury", domain: "mercuryinsurance.com", n: 9 }];
  assert.equal(resolveRivals(seen, [{ name: "Mercury", domain: "mercury.com" }])("Mercury", null).key, "competitor:mercury.com");
  assert.equal(resolveRivals([...seen, { name: "Mercury", domain: "other.com", n: 1 }], [])("Mercury", null).key, "competitor:mercuryinsurance.com");
  assert.equal(resolveRivals([], [])("Nobody", null).key, "competitor:name/nobody");
});

test("two brands on one website stay apart", () => {
  const who = resolveRivals([{ name: "Google Sheets", domain: "google.com", n: 3 }, { name: "Looker", domain: "google.com", n: 2 }], []);
  assert.notEqual(who("Google Sheets", "google.com").key, who("Looker", "google.com").key);
});

test("a rival whose name holds the brand's stays a rival", () => {
  const fold = newFold();
  addRun(fold, "2026-12-01T00:00:00Z", [chat(P1, [["Acme Insurance", "acmeinsurance.com"], ["Acme"]], [])]);
  const g = graph({ answers: foldDone(fold), rivals: [] });
  assert.equal(g.things.get("competitor:acmeinsurance.com")?.name, "Acme Insurance");
  assert.deepEqual(g.out.get(`prompt:${P1}`)!.filter((l) => l.kind === "named").map((l) => l.to_key).sort(), ["brand:b1", "competitor:acmeinsurance.com"]);
});

test("answers are counted by AI with the first and last day, and only for tracked prompts", () => {
  const g = graph();
  const l = g.out.get(`prompt:${P1}`)!.find((x) => x.to_key === "competitor:hubspot.com")!;
  assert.deepEqual([l.times, l.seen_first, l.seen_last, l.data.by_ai], [2, "2026-11-01", "2026-12-10", { chatgpt: 1, gemini: 1 }]);
  assert.equal(find(g, "gone").total, 0);
});

test("one page cited at two addresses is one source, and the competitor owns it", () => {
  const g = graph();
  const s = [...g.things.values()].filter((t) => t.kind === "source" && t.key.includes("/crm"));
  assert.deepEqual(s.map((t) => t.key), ["source:hubspot.com/crm"]);
  assert.ok(g.into.get(s[0].key)!.some((l) => l.kind === "owns" && l.from_key === "competitor:hubspot.com"));
});

test("a page AI cites, a search and the plan meet on the brand's own page", () => {
  const g = graph();
  const page = resolve(g, "The Acme CRM");
  assert.ok("thing" in page);
  const seen = look(g, page.thing).linked;
  assert.deepEqual(Object.keys(seen).sort(), ["cited in AI answers to", "reached from the search"]);
  assert.equal(seen["reached from the search"].top[0].name, "crm startups");
});

test("trace finds the way and never goes through the brand or a topic", () => {
  const g = graph();
  const at = (k: string) => g.things.get(k)!;
  const r = trace(g, at("competitor:hubspot.com"), at("page:acme.com/blog/hubspot-alternatives"));
  assert.equal(r.steps, 2);
  assert.deepEqual(r.paths[0].map((s) => s.says), ["mentioned in", "is live at"]);
  assert.deepEqual(trace(g, at("buyer:founders"), at("product:p1")).paths, []);
});

test("gaps: the prompt that never names the brand, with who is named instead", () => {
  const m = missing(graph());
  assert.deepEqual(m.prompts_that_never_name_you.top.map((p) => [p.prompt, p.named_instead]), [["How to track deals", ["HubSpot"]]]);
  assert.deepEqual(m.competitors_with_no_piece.top.map((c) => c.competitor), ["Tallo"]);
  assert.equal(m.products_with_no_piece.total, 1);
});

test("what changed: new and gone since a day, and nothing without older answers", () => {
  const c = changed(graph(), "2026-12-01") as Exclude<ReturnType<typeof changed>, { note: string }>;
  assert.deepEqual(c.competitors_new_in_answers.top.map((t) => t.name), ["Tallo"]);
  assert.deepEqual(c.prompts_that_stopped_naming_you.top.map((p) => p.prompt), ["Best CRM for startups"]);
  assert.ok("note" in changed(graph(), "2026-10-01"));
});

test("a name two companies share makes no guess in the text", () => {
  const g = graph({ rivals: [{ name: "Tallo", domain: "tallo.io" }, { name: "Tallo", domain: "tallo.org" }] });
  assert.ok(!g.out.get("knowledge:k1")!.some((l) => l.kind === "mentions"));
  assert.equal(graph().out.get("knowledge:k1")!.find((l) => l.kind === "mentions")?.to_key, "competitor:tallo.io");
});

test("every link joins two things there, and keys fit the database's index", () => {
  const long = "x".repeat(3000);
  const { things, links } = buildGraph(input({ searches: [{ query: long, page: `/${long}`, impressions: 1 }, { query: `${long}y`, page: "/", impressions: 1 }] }));
  const keys = new Set(things.map((t) => t.key));
  assert.equal(keys.size, things.length);
  assert.ok(links.every((l) => keys.has(l.from_key) && keys.has(l.to_key)));
  assert.ok(things.every((t) => t.key.length < 200));
  assert.equal(things.filter((t) => t.kind === "search" && t.name.startsWith("xxx")).length, 2);
});

test("the brief says who, what and how many in a few lines", () => {
  const text = brandBrief(graph(), "2026-12-24");
  assert.match(text, /^Acme \(acme\.com\)/);
  assert.match(text, /AI answers read: 3, and 1 named Acme/);
  assert.match(text, /HubSpot 3/);
});
