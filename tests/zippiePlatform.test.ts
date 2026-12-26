// Zippie reaching the whole platform: the Research pages (zippieResearch.ts) and AI Shopping, Visitors, Automations and
// Email reports (zippiePlatform.ts). DataForSEO and the task counter are faked at fetch, so the real charging runs.
// Dec 2026: asked for the traffic of a site it didn't own, Zippie said Search Console didn't cover it and gave up.
import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, test } from "node:test";
import { fakeDb } from "./fakeDb.ts";

process.env.DFS_LOGIN = "test";
process.env.DFS_PASSWORD = "test";
process.env.SUPABASE_URL = "https://db.test";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.test";
process.env.SUPABASE_SECRET_KEY = "test";

const net = { dfs: [] as string[], taken: 0, givenBack: 0, broken: false, plan: null as Record<string, unknown> | null };
const kw = (keyword: string, volume: number, rank: number, etv: number, url: string) => ({
  keyword_data: { keyword, keyword_info: { search_volume: volume }, keyword_properties: { keyword_difficulty: 30 }, search_intent_info: { main_intent: "commercial" } },
  ranked_serp_element: { serp_item: { rank_group: rank, url, etv } },
  first_domain_serp_element: { rank_group: rank, url },
});
const organic = { count: 5400, etv: 81234, pos_1: 100, pos_2_3: 200, pos_4_10: 600 };
function dataForSeo(path: string) {
  if (/ranked_keywords|domain_intersection/.test(path)) return { total_count: 2, items: [kw("ai employee", 9900, 4, 900, "https://mio.xyz/blog/ai"), kw("mio", 500, 1, 2400, "https://mio.xyz/")], metrics: { organic } };
  if (/domain_rank_overview/.test(path)) return { items: [{ metrics: { organic } }] };
  if (/relevant_pages/.test(path)) return { items: [{ page_address: "https://mio.xyz/", metrics: { organic: { etv: 2400, count: 12 } } }] };
  if (/competitors_domain/.test(path)) return { items: [{ domain: "rival.com", intersections: 40, full_domain_metrics: { organic: { count: 900, etv: 7000 } } }] };
  if (/backlinks\/summary/.test(path)) return { rank: 420, backlinks: 1200, referring_domains: 300 };
  if (/bulk_traffic/.test(path)) return { items: [{ target: "small.com", metrics: { organic: { etv: 10, count: 5 } } }, { target: "big.com", metrics: { organic: { etv: 900, count: 80 } } }] };
  return { items: [] };
}
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes("dataforseo.com")) {
    net.dfs.push(url);
    if (net.broken) return new Response("no", { status: 500 });
    return Response.json({ status_code: 20000, cost: 0.01, tasks: [{ status_code: 20000, cost: 0.01, result: [dataForSeo(url)] }] });
  }
  if (url.includes("/rpc/take_tasks")) {
    net.taken += JSON.parse(String(init?.body)).p_n;
    return Response.json(0);
  }
  if (url.includes("/rpc/give_back_tasks")) {
    const b = JSON.parse(String(init?.body));
    net.givenBack += b.p_plan_n + b.p_pack_n;
    return Response.json(null);
  }
  if (url.includes("/workspaces")) return Response.json(net.plan ? [net.plan] : []);
  if (url.startsWith("https://db.test")) return Response.json([]);
  throw new Error(`no network in tests: ${url}`);
}) as typeof fetch;

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { toolDefs } = await import("../src/lib/ask.ts");
const { ZIPPIE_TOOLS } = await import("../src/lib/zippieTools.ts");
const { TASK_COST } = await import("../src/lib/plans.ts");
const { charge, metered } = await import("../src/lib/meter.ts");
const { backlinkTarget } = await import("../src/lib/backlinkReport.ts");
const { forgetEntitlement } = await import("../src/lib/entitlements.ts");

const WS = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const ME = "me-1";
const brand = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", workspace_id: WS, name: "Momos", domain: "momos.com", created_at: "2026-01-01", shop_mode: "auto", shop_on: false };
const automation = (id: string, over: Record<string, unknown> = {}) => ({ id, workspace_id: WS, name: id, trigger: "schedule", event: null, steps: [{ id: "s1", type: "ask", prompt: "Check visibility", skill: null }], repeat: "daily", weekday: null, monthday: null, hour: 9, timezone: "UTC", active: false, created_by: "someone-else", next_run_at: null, ...over });
const world = () =>
  fakeDb({
    brands: [brand],
    sites: [{ id: "site-1", workspace_id: WS, brand_id: brand.id, domain: "momos.com", profile: { country: "United States" } }],
    workspace_members: [{ workspace_id: WS, user_id: ME, email: "me@momos.com" }, { workspace_id: WS, user_id: "u2", email: "team@momos.com" }, { workspace_id: OTHER, user_id: "u3", email: "stranger@other.com" }],
    zippie_tasks: [automation("ours"), automation("theirs", { workspace_id: OTHER })],
    report_schedules: [{ id: "their-report", workspace_id: OTHER, active: true, name: "Theirs", cadence: "weekly", weekday: 1, hour: 9, timezone: "UTC", recipients: [] }],
  });
type Out = Record<string, never> & { [k: string]: unknown };
/** Run a tool the way a chat does: inside a meter that already holds Claude's cost. */
const run = (name: string, args: Record<string, unknown> = {}, over: Record<string, unknown> = {}, db = world()) =>
  metered(null, "Zippie", async () => {
    charge("claude", 0.05);
    const tool = ZIPPIE_TOOLS.find((t) => t.name === name);
    assert.ok(tool, `no tool ${name}`);
    return (await tool.run({ db: db as never, ws: WS, userId: ME, canEdit: true, threadId: "t", ...over }, args, () => {})) as Out;
  });

beforeEach(() => {
  Object.assign(net, { dfs: [], taken: 0, givenBack: 0, broken: false, plan: null });
  forgetEntitlement(WS);
});

test("Zippie is offered a tool for every area of the platform", () => {
  const names = new Set(toolDefs(true).map((t) => t.name));
  for (const n of ["domain_research", "compare_domains", "keyword_report", "keyword_research", "get_backlinks", "keyword_gap", "get_ai_shopping", "add_shopping_prompts", "get_visitors", "list_automations", "create_automation", "turn_automation", "run_automation", "list_email_reports", "create_email_report", "turn_email_report", "add_prompts", "create_draft"]) assert.ok(names.has(n), n);
  // Publishing and rewriting a draft go through a card the person presses, never straight from chat.
  for (const n of ["publish_draft", "update_draft"]) assert.ok(!names.has(n), n);
  const viewer = new Set(toolDefs(false).map((t) => t.name));
  for (const n of ["keyword_research", "add_prompts", "create_draft"]) assert.ok(!viewer.has(n), n);
});

test("domain_research reads a site the brand doesn't own, charges once, and is free the second time", async () => {
  const r = await run("domain_research", { domain: "https://www.mio.xyz/pricing" });
  assert.equal(r.domain, "mio.xyz");
  assert.equal(r.visits_a_month, 81234);
  assert.equal(r.ranking_keywords, 5400);
  assert.equal((r.top_keywords as { keyword: string }[])[0].keyword, "mio");
  assert.equal((r.top_pages as { url: string }[])[0].url, "https://mio.xyz/");
  assert.equal((r.competitors as { domain: string }[])[0].domain, "rival.com");
  assert.equal(r.tasks_used, TASK_COST.domain);
  assert.deepEqual([net.taken, net.givenBack], [TASK_COST.domain, 0]);

  const calls = net.dfs.length;
  const again = await run("domain_research", { domain: "mio.xyz" });
  assert.equal(net.dfs.length, calls);
  assert.equal(again.tasks_used, 0);
  // The chat's own meter holds Claude's cost, so the tasks only come back because the lookup has its own.
  assert.equal(net.givenBack, TASK_COST.domain);

  // A viewer sees what's saved, and can't pay for something new.
  assert.equal((await run("domain_research", { domain: "mio.xyz" }, { canEdit: false })).visits_a_month, 81234);
  const before = net.taken;
  await assert.rejects(run("domain_research", { domain: "never-looked-up.com" }, { canEdit: false }), /Ask an editor/);
  assert.deepEqual([net.dfs.length, net.taken], [calls, before]);
});

test("a failed lookup gives its tasks back once", async () => {
  net.broken = true;
  await assert.rejects(run("domain_research", { domain: "broken.com" }));
  assert.deepEqual([net.taken, net.givenBack], [TASK_COST.domain, TASK_COST.domain]);
});

test("a plan without SEO Research is refused before anything is spent", async () => {
  net.plan = { plan: "foundation", plan_status: "active", trial_ends_at: null, period_end: null, extras: { track: "visibility" } };
  await assert.rejects(run("domain_research", { domain: "locked.com" }), /Billing page/);
  assert.deepEqual([net.dfs.length, net.taken], [0, 0]);
});

test("backlinks, the keyword gap and comparing sites answer and charge the pages' prices", async () => {
  const links = await run("get_backlinks", { target: "mio.xyz" });
  assert.deepEqual([links.authority, links.backlinks, links.linking_sites, links.tasks_used], [42, 1200, 300, TASK_COST.backlinks]);
  const gap = await run("keyword_gap", { competitor: "mio.xyz" });
  assert.deepEqual([gap.our_site, gap.competitor, gap.tasks_used], ["momos.com", "mio.xyz", TASK_COST.gap]);
  assert.equal((gap.only_them as { keyword: string }[])[0].keyword, "ai employee");
  await assert.rejects(run("keyword_gap", { competitor: "momos.com" }), /own site/);
  const many = await run("compare_domains", { domains: ["small.com", "big.com", "not a site"] });
  assert.deepEqual((many.sites as { domain: string }[]).map((s) => s.domain), ["big.com", "small.com"]);
  await assert.rejects(run("domain_research", { domain: "mio.xyz", country: "Atlantis" }), /No Google data/);
});

// Dec 2026: the Backlinks page turned down every bare domain and only took addresses with a path.
test("backlinkTarget takes a whole site as well as one page", () => {
  assert.equal(backlinkTarget("acme.com"), "acme.com");
  assert.equal(backlinkTarget("https://www.acme.com/"), "acme.com");
  assert.equal(backlinkTarget("acme.com/blog/post"), "https://acme.com/blog/post");
  assert.equal(backlinkTarget("not a site"), null);
});

test("keyword_report answers for one keyword", async () => {
  const r = await run("keyword_report", { keyword: "AI employee" });
  assert.equal(r.keyword, "ai employee");
  assert.equal(r.tasks_used, TASK_COST.keyword);
});

test("automations: made turned off, changed only by their maker or an editor, and never in another workspace", async () => {
  const db = world();
  const made = (await run("create_automation", { name: "Weekly check", trigger: "schedule", repeat: "weekly", weekday: "Friday", hour: 9, timezone: "Europe/London", steps: [{ type: "ask", prompt: "Check AI visibility" }, { type: "email", to: "me" }] }, { canEdit: false }, db)).automation as Record<string, unknown>;
  assert.deepEqual([made.on, made.starts, made.needs, made.next_run], [false, "Every Friday at 09:00", null, null]);
  const on = (await run("turn_automation", { id: made.id, on: true }, { canEdit: false }, db)).automation as Record<string, unknown>;
  assert.equal(on.on, true);
  assert.ok(on.next_run);
  await assert.rejects(run("turn_automation", { id: "ours", on: true }, { canEdit: false }, db), /or an editor/);
  for (const name of ["turn_automation", "run_automation"]) await assert.rejects(run(name, { id: "theirs", on: true }, {}, db), /No automation with that id/);
  const list = (await run("list_automations", {}, {}, db)).automations as { name: string }[];
  assert.deepEqual(list.map((a) => a.name).sort(), ["Weekly check", "ours"]);
});

test("an automation can't start or schedule more work by itself", async () => {
  for (const name of ["create_automation", "turn_automation", "run_automation", "create_email_report", "turn_email_report"]) await assert.rejects(run(name, { id: "ours", on: true }, { unattended: true }), /can't start or schedule/, name);
});

test("email reports from chat only go to teammates, and default to the person asking", async () => {
  const db = world();
  const args = { pages: ["prompts"], cadence: "weekly", weekday: "Monday", hour: 8, timezone: "UTC" };
  const r = (await run("create_email_report", args, {}, db)).report as Record<string, unknown>;
  assert.deepEqual([r.to, r.on, r.sends], [["me@momos.com"], true, "Every Monday at 08:00"]);
  for (const to of ["stranger@other.com", "someone@evil.com"]) await assert.rejects(run("create_email_report", { ...args, recipients: ["team@momos.com", to] }, {}, db), /Not in this workspace/);
  await assert.rejects(run("create_email_report", args, { canEdit: false }, db), /Only editors/);
  assert.equal(((await run("turn_email_report", { id: r.id, on: false }, {}, db)).report as { on: boolean }).on, false);
  await assert.rejects(run("turn_email_report", { id: "their-report", on: false }, {}, db), /gone/);
  assert.equal(((await run("list_email_reports", {}, {}, db)).reports as unknown[]).length, 1);
});

test("visitors show companies, never people's names or emails", async () => {
  const db = world();
  assert.equal((await run("get_visitors", {}, {}, db)).connected, false);
  const at = new Date().toISOString();
  db.tables.visitor_sites = [{ brand_id: brand.id, domain: "momos.com", seen_at: at }];
  db.tables.site_visits = [{ id: "v1", brand_id: brand.id, day: at.slice(0, 10), first_seen: at, last_seen: at, company_domain: "acme.com", company_name: "Acme", country: "US", city: "Austin", source: "Direct", referrer: "", pages: [{ p: "/pricing", t: Date.now() }], active_ms: 9000, person_email: "jo@acme.com", person_name: "Jo Privatename", form_page: "/demo", filled_at: at }];
  const r = await run("get_visitors", {}, {}, db);
  const [c] = r.companies as Record<string, unknown>[];
  assert.deepEqual([c.name, c.people_known, c.pages], ["Acme", 1, ["/pricing"]]);
  assert.doesNotMatch(JSON.stringify(r), /Privatename|jo@acme/);
});

test("AI Shopping says when it's off, and new questions skip ones already tracked", async () => {
  const db = world();
  assert.equal((await run("get_ai_shopping", {}, {}, db)).on, false);
  db.tables.shop_prompts = [{ brand_id: brand.id, prompt: "best dumplings", active: true }];
  const r = await run("add_shopping_prompts", { prompts: [{ prompt: "the best dumplings" }, { prompt: "frozen momos under $20" }] }, {}, db);
  assert.deepEqual(r.added, ["frozen momos under $20"]);
  await assert.rejects(run("add_shopping_prompts", { prompts: [] }, { canEdit: false }, db), /Only editors/);
});
