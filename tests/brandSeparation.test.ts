// Each brand in a workspace stays apart (Dec 2026): its Knowledge, plan, drafts, automations, alerts and task count.
// What used to go wrong is in the test names.
import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, test } from "node:test";
import { fakeDb } from "./fakeDb.ts";

process.env.SUPABASE_URL = "https://db.test";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.test";
process.env.SUPABASE_SECRET_KEY = "test";

const net = { brandTasks: [] as Record<string, unknown>[], returned: [] as Record<string, unknown>[], taken: 0, limit: Infinity };
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const body = init?.body ? JSON.parse(String(init.body)) : {};
  if (url.includes("/rpc/take_brand_tasks")) {
    net.brandTasks.push(body);
    return Response.json(body.p_n <= net.limit);
  }
  if (url.includes("/rpc/give_back_brand_tasks")) return net.returned.push(body), Response.json(null);
  if (url.includes("/rpc/take_tasks")) return (net.taken += body.p_n), Response.json(0);
  if (url.startsWith("https://db.test")) return Response.json([]);
  throw new Error(`no network in tests: ${url}`);
}) as typeof fetch;

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { matchBrand, brandOfSite } = await import("../src/lib/brandPick.ts");
const { brandOf, findOwn } = await import("../src/lib/zippieBrand.ts");
const { knowledgeFor, addKnowledge } = await import("../src/lib/knowledgeServer.ts");
const { siteForBrand } = await import("../src/lib/db.ts");
const { cleanAutomation, listening } = await import("../src/lib/zippieTasks.ts");
const { ZIPPIE_TOOLS } = await import("../src/lib/zippieTools.ts");
const { eventBrandOf, alertTargetFor } = await import("../src/lib/integrations.ts");
const { take, forgetEntitlement } = await import("../src/lib/entitlements.ts");
const { chargeTo, metered } = await import("../src/lib/meter.ts");

const WS = "11111111-1111-4111-8111-111111111111";
const A = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", workspace_id: WS, name: "Acme", domain: "acme.com", created_at: "2026-01-01" };
const B = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", workspace_id: WS, name: "Bolt", domain: "bolt.io", created_at: "2026-02-01" };
const page = (id: string, brand_id: string | null, more = {}) => ({ id, workspace_id: WS, name: id, kind: "note", source: "", scope: "workspace", project_id: null, brand_id, created_at: id, ...more });
const world = (more: Record<string, Record<string, unknown>[]> = {}) =>
  fakeDb({
    brands: [A, B],
    sites: [{ id: "site-a", workspace_id: WS, brand_id: A.id, domain: A.domain }, { id: "site-b", workspace_id: WS, brand_id: B.id, domain: B.domain }],
    docs: [
      { id: "doc-a", workspace_id: WS, site_id: "site-a", title: "Pricing guide", content: { type: "doc", content: [] }, words: 10, updated_at: "2026-03-01" },
      { id: "doc-b", workspace_id: WS, site_id: "site-b", title: "Pricing guide", content: { type: "doc", content: [] }, words: 10, updated_at: "2026-04-01" },
      { id: "doc-b2", workspace_id: WS, site_id: "site-b", title: "Bolt sizes", content: { type: "doc", content: [] }, words: 10, updated_at: "2026-04-01" },
    ],
    ...more,
  });
type Db = ReturnType<typeof world>;
const chat = (db: Db, brandId?: string) => ({ db, ws: WS, userId: "me", threadId: "t", canEdit: true, where: brandId ? { brand: null, brandId, page: "" } : null }) as never;
const tool = (name: string, args: Record<string, unknown>, ctx: never) => ZIPPIE_TOOLS.find((t) => t.name === name)!.run(ctx, args, () => {}) as Promise<Record<string, unknown>>;

beforeEach(() => {
  Object.assign(net, { brandTasks: [], returned: [], taken: 0, limit: Infinity });
  forgetEntitlement(WS);
});

test("a brand is matched by its name or website, and never guessed", () => {
  assert.equal(matchBrand([A, B], "https://www.bolt.io/pricing")?.name, "Bolt");
  assert.equal(matchBrand([A, B], "acm")?.name, "Acme");
  const two = [A, { ...B, name: "Acme UK", domain: "acme.co.uk" }];
  assert.equal(matchBrand(two, "acme")?.id, A.id, "an exact name wins over part of one");
  assert.equal(matchBrand(two, "cme"), null, "two brands have it");
  assert.equal(matchBrand([A, B], "nobody"), null);
  assert.equal(matchBrand([A, B], ""), null);
});

test("a website fix is for the site's own brand (it used the workspace's oldest)", () => {
  assert.equal(brandOfSite([A, B], B.id, "blog.example.com")?.name, "Bolt");
  assert.equal(brandOfSite([A, B], null, "www.bolt.io")?.name, "Bolt");
  assert.equal(brandOfSite([A, B], null, "other.com"), null);
});

test("Zippie works on the chat's brand and asks when it isn't clear (it took the first one)", async () => {
  assert.equal((await brandOf(chat(world(), B.id), undefined)).name, "Bolt");
  assert.equal((await brandOf(chat(world(), B.id), "Acme")).name, "Acme", "a brand named in the question wins");
  await assert.rejects(brandOf(chat(world()), undefined), /Say which brand: Acme \(acme\.com\), Bolt \(bolt\.io\)/);
  await assert.rejects(brandOf(chat(world(), B.id), "Nobody"), /Say which brand/);
  assert.equal((await brandOf(chat(world({ brands: [A] })), undefined)).name, "Acme", "one brand needs no question");
});

test("a draft is found by title in the brand's own plan (it opened whichever brand's was newest)", async () => {
  assert.equal((await tool("read_draft", { title: "pricing" }, chat(world(), A.id))).id, "doc-a");
  await assert.rejects(tool("read_draft", { title: "Bolt sizes" }, chat(world(), A.id)), /Acme has nothing by that name\. Bolt does/);
  await assert.rejects(tool("read_draft", { title: "pricing" }, chat(world())), /More than one brand has that: Acme, Bolt/);
  assert.equal((await tool("read_draft", { title: "Bolt sizes" }, chat(world()))).id, "doc-b2", "only one brand has it, so it's clear");
  const listed = (await tool("read_draft", {}, chat(world(), A.id))).drafts as { id: string }[];
  assert.deepEqual(listed.map((d) => d.id), ["doc-a"]);
  assert.deepEqual(await findOwn(chat(world(), A.id), undefined, async () => []), []);
});

test("work for a brand reads its own Knowledge and the pages for all brands, never another's", async () => {
  const db = world({ ask_knowledge: [page("1-shared", null), page("2-a", A.id), page("3-b", B.id)] });
  const ids = async (brand: string | null) => (await knowledgeFor<{ id: string; kind: string; source: string }>(db as never, WS, brand, "id, name, kind, source")).map((p) => p.id).sort();
  assert.deepEqual(await ids(A.id), ["1-shared", "2-a"]);
  assert.deepEqual(await ids(B.id), ["1-shared", "3-b"]);
  assert.deepEqual(await ids(null), ["1-shared"]);
});

test("before the database is updated, Knowledge still reads and saves", async () => {
  const saved: Record<string, unknown>[] = [];
  const old = {
    from: (t: string) => {
      const real = world({ ask_knowledge: [{ ...page("1", null), kind: "url", source: "https://acme.com/x" }, { ...page("2", null), kind: "url", source: "https://bolt.io/y" }] }).from(t);
      const missing = { data: null, error: { message: "column ask_knowledge.brand_id does not exist" } };
      const no: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => Promise.resolve(missing).then(ok) };
      for (const k of ["eq", "or", "is", "order", "select"]) no[k] = () => no;
      if (t !== "ask_knowledge") return real;
      return { select: (cols: string) => (cols.includes("brand_id") ? no : real.select(cols)), insert: (rows: Record<string, unknown>[]) => ("brand_id" in rows[0] ? no : (saved.push(...rows), real.insert(rows))) };
    },
  };
  const pages = await knowledgeFor<{ id: string; kind: string; source: string }>(old as never, WS, B.id, "id, name, kind, source");
  assert.deepEqual(pages.map((p) => p.id), ["2"]);
  const made = await addKnowledge(old as never, [{ workspace_id: WS, name: "New", brand_id: A.id }], "id, name, brand_id");
  assert.equal(made.error, null);
  assert.deepEqual(saved, [{ workspace_id: WS, name: "New" }]);
});

test("two brands with one website each have their own plan (they shared one)", async () => {
  const uk = { ...B, name: "Acme UK", domain: "acme.com" };
  const db = world({ brands: [A, uk], sites: [{ id: "site-a", workspace_id: WS, brand_id: A.id, domain: "acme.com", profile: {} }] });
  const one = await siteForBrand(db as never, A as never, true);
  const two = await siteForBrand(db as never, uk as never, true);
  assert.equal(one?.id, "site-a");
  assert.ok(two && two.id !== "site-a");
  assert.equal((await siteForBrand(db as never, uk as never, true))?.id, two.id, "made once");
  assert.equal(db.tables.sites.find((s) => s.id === "site-a")?.brand_id, A.id, "the first brand keeps its plan");
});

test("a plan from before brands had one goes to the brand with its website", async () => {
  const db = world({ sites: [{ id: "old", workspace_id: WS, brand_id: null, domain: "acme.com", profile: {} }] });
  assert.equal((await siteForBrand(db as never, A as never, true))?.id, "old");
  assert.equal(db.tables.sites[0].brand_id, A.id);
});

test("a scheduled automation keeps its brand (only event ones did)", () => {
  for (const trigger of ["manual", "schedule", "event"]) {
    const r = cleanAutomation({ trigger, brand_id: B.id });
    assert.ok("value" in r && r.value.brand_id === B.id, trigger);
  }
});

test("an automation limited to one brand starts when that brand's page goes live (it never did)", async () => {
  const payload = { ...(await eventBrandOf(world() as never, B.id)), title: "Hello", url: "https://bolt.io/hello" };
  assert.deepEqual(payload.brand, { id: B.id, name: "Bolt", domain: "bolt.io" });
  const t = { active: true, trigger: "event", event: "post.published" };
  const on = listening([{ ...t, id: "a", brand_id: A.id }, { ...t, id: "b", brand_id: B.id }, { ...t, id: "all", brand_id: null }] as never, "post.published", payload) as { id: string }[];
  assert.deepEqual(on.map((x) => x.id), ["b", "all"]);
});

test("a brand's messages go to its own channels, and to the workspace's where it has none", async () => {
  const db = world({ integrations: [{ workspace_id: WS, slack_webhook: "ws-slack", discord_webhook: "ws-discord" }], brand_settings: [{ brand_id: B.id, teams_webhook: "b-teams", slack_channel: "b-slack" }] });
  const bolt = await alertTargetFor(db as never, WS, B.id);
  assert.deepEqual(bolt, { slack: "b-slack", teams: "b-teams", discord: "ws-discord", points: 5 });
  const acme = await alertTargetFor(db as never, WS, A.id);
  assert.deepEqual(acme, { slack: "ws-slack", teams: null, discord: "ws-discord", points: 5 });
});

test("tasks count on the brand the work is for, and stop at its own limit without touching the plan's", async () => {
  await metered(WS, "x", async () => assert.ok((await take(WS, "tasks", 5)).ok), { brandId: B.id });
  assert.equal(net.brandTasks[0].p_brand, B.id);
  assert.equal(net.brandTasks[0].p_n, 5);
  assert.equal(net.taken, 5);
  net.limit = 3;
  await metered(WS, "x", async () => {
    chargeTo(A.id);
    const r = await take(WS, "tasks", 5);
    assert.ok(!r.ok);
    assert.match((await r.response.json()).error, /at its own limit/);
  });
  assert.equal(net.brandTasks[1].p_brand, A.id);
  assert.equal(net.taken, 5, "the plan's tasks weren't used");
});

test("work about no single brand counts on the workspace only", async () => {
  await metered(WS, "x", async () => assert.ok((await take(WS, "tasks", 2)).ok));
  assert.equal(net.brandTasks.length, 0);
  assert.equal(net.taken, 2);
});

