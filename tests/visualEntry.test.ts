// The ways a person starts the visual agent (docs/draft-visuals-design.md, section 3): Write draft, the editor's
// Add visuals (POST /api/visuals), Zippie's add_visuals and the MCP add_visuals tool. Each starts the same run.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { mock, test, type TestContext } from "node:test";
import type { BriefRow, ResearchPack, WriterBrief, WriterContext } from "../src/lib/writerBrief.ts";
import type { DraftDeps, DraftRow, DraftStore } from "../src/lib/writerDraft.ts";
import type { ImagesOut } from "../src/lib/writerImageTypes.ts";
import { fakeDb, type FakeDb } from "./fakeDb.ts";

["SUPABASE_SECRET_KEY", "APP_URL", "DFS_LOGIN", "DFS_PASSWORD"].forEach((k) => delete process.env[k]);
globalThis.fetch = (() => Promise.reject(new Error("no network in tests"))) as typeof fetch;
register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { runDraft } = await import("../src/lib/writerDraft.ts");
const { addVisuals, START_FAILED, VISUALS_OFF } = await import("../src/lib/visuals/add.ts");
const { StartError } = await import("../src/lib/visuals/server.ts");
const { visualAgentOn } = await import("../src/lib/aiSettings.ts");
const { TASK_COST } = await import("../src/lib/plans.ts");
const { TOOLS } = await import("../src/lib/mcp/tools.ts");
const { handleOne } = await import("../src/lib/mcp/server.ts");
const { isBranded } = await import("../src/lib/mcp/whiteLabel.ts");
const { ZIPPIE_TOOLS } = await import("../src/lib/zippieTools.ts");
const { pieceStatus } = await import("../src/lib/zippieWriter.ts");
const { writerStateFor, writerStates } = await import("../src/lib/writerLibrary.ts");
const { toolDefs } = await import("../src/lib/ask.ts");
const { autopilotAfterDraft, draftVisuals } = await import("../src/lib/writerServer.ts");

const WS = "11111111-1111-4111-8111-111111111111";
const BRAND = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Acme Bakery", domain: "acmebakery.com" };
const SITE = "site-a";
const DOC = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ITEM = "item-a";
const EXTERNAL = "posts/sourdough.md";
const PLACED = 2;
const NOTES = 1;
const CONFLICT = 409;
const FAILED = 500;
const OFF = 403;
const TOO_MANY = 429;
const WORDS = 900;
const SHOT_W = 1600;
const SHOT_H = 1000;

// ─────────────── Write draft ───────────────
const p = (text: string) => ({ type: "p" as const, text, items: [], rows: [] });
const research = { sources: [{ n: 1, url: "https://a.com/x", title: "A", domain: "a.com", kind: "serp" as const, position: 1, words: WORDS }], questions: [], engines: [], topPages: "", aiAnswers: "" };
const ctx: WriterContext = { brand: { name: "Acme", domain: "acme.com" }, voice: null, kit: null, guidelines: null, sitemap: [] };
const pack: ResearchPack = { keyword: "crm", pages: [{ url: "https://a.com/x", title: "A", domain: "a.com", kind: "serp", position: 1, words: WORDS, headings: [], body: "HubSpot has a free plan." }], questions: [], aiOverview: "", answers: [] };
const brief: WriterBrief = {
  titles: ["Best CRMs"],
  h1: "Best CRMs",
  metaDescription: "",
  slug: "best-crms",
  searchIntent: "",
  reader: "",
  angle: "",
  wordTarget: WORDS,
  outline: [{ h2: "1. HubSpot", points: ["Free plan"], h3: [], sources: [1] }],
  entities: [],
  gaps: [],
  faqs: [],
  internalLinks: [],
  cta: { text: "", where: "" },
  modules: [],
  images: [{ placement: "1. HubSpot", kind: "screenshot", shows: "HubSpot", alt: "HubSpot's homepage", url: "https://hubspot.com/" }],
  research,
  model: "m",
  at: "",
};
const briefRow: BriefRow = { id: "b1", workspace_id: "w1", brand_id: "br1", site_id: "s1", item_id: "i1", keyword: "crm", research_run_id: "r1", status: "approved", step: "done", brief, notes: "", note: null, version: 1, error: null };
const draftRow = (): DraftRow => ({ id: "d1", workspace_id: "w1", brand_id: "br1", site_id: "s1", item_id: "i1", brief_id: "b1", doc_id: null, status: "generating", step: "sections", version: 1, note: null, sections: [], checked: null, check_at: null, modules: [], period: "2026-12", words: 0, error: null, ready_at: null });
const SHOT: ImagesOut = { state: "done", placed: [{ placement: "1. HubSpot", kind: "screenshot", src: "https://cdn/x.jpg", alt: "HubSpot's homepage", width: SHOT_W, height: SHOT_H }], missing: [], featured: null };

/** A draft and its doc in memory, with what happened in order: the doc saved, the run started, the draft ready. */
function memory() {
  const db = { row: draftRow(), docs: [] as { id: string; content: Record<string, unknown>; meta: Record<string, unknown> }[], events: [] as string[] };
  const store: DraftStore = {
    draft: async () => structuredClone(db.row),
    brief: async () => structuredClone(briefRow),
    update: async (_id, patch) => {
      if (patch.status === "ready") db.events.push("ready");
      Object.assign(db.row, structuredClone(patch));
    },
    saveDoc: async (_d, doc) => {
      db.events.push("saveDoc");
      db.docs.push({ id: "doc1", content: doc.content, meta: doc.meta });
      return "doc1";
    },
  };
  return { db, store };
}

/** The draft's paid calls as fakes, with the old image step and the visual agent counting what they were asked. */
function draftDeps(agent: boolean | null, events: string[]) {
  const seen = { images: 0, asked: [] as string[], starts: [] as unknown[] };
  const visuals = {
    on: async (workspaceId: string) => (seen.asked.push(workspaceId), Boolean(agent)),
    start: async (args: { workspaceId: string; docId: string; draftId: string }) => {
      events.push("start");
      seen.starts.push(args);
    },
  };
  const images = async () => {
    seen.images += 1;
    return SHOT;
  };
  const deps: DraftDeps = {
    context: async () => ({ ctx, pack }),
    writeSection: async () => ({ blocks: [p("HubSpot has a free plan for small teams that want to start without paying [per A](https://a.com/x).")] }),
    check: async () => ({ cut: [] }),
    buildModule: async () => ({ html: "" }),
    images,
    ...(agent === null ? {} : { visuals }),
    model: "m",
  };
  return { deps, seen };
}

const nodes = (doc: { content: Record<string, unknown> }) => (doc.content.content as { type: string }[]).map((n) => n.type);

test("runDraft with visualAgent on skips the old image step and starts a run after saving", async () => {
  const { db, store } = memory();
  const { deps, seen } = draftDeps(true, db.events);
  assert.deepEqual(await runDraft(store, deps, "d1", 1), { state: "done" });
  assert.equal(seen.images, 0, "the old image step never runs");
  assert.deepEqual(db.row.images, { placed: [], missing: [], featured: null });
  assert.ok(seen.asked.length > 0 && seen.asked.every((ws) => ws === "w1"), "the flag is read for the draft's workspace");
  assert.deepEqual(seen.starts, [{ workspaceId: "w1", docId: "doc1", draftId: "d1" }]);
  assert.deepEqual(db.events, ["saveDoc", "start", "ready"], "the run starts on the saved doc, before the draft is marked ready");
  assert.ok(!nodes(db.docs[0]).includes("image") && !nodes(db.docs[0]).includes("note"), "no old images or image notes: the agent adds them");
  assert.equal(db.docs[0].meta.image, undefined, "the featured image is the agent's too");
  assert.equal(db.row.status, "ready");

  // A job run again on the finished draft starts nothing more.
  await runDraft(store, deps, "d1", 1);
  assert.equal(seen.starts.length, 1);
});

test("runDraft with visualAgent off still calls the old image step", async () => {
  // Off, and a server with no visual agent wired in at all.
  const runs = [false, null].map(async (agent) => {
    const { db, store } = memory();
    const { deps, seen } = draftDeps(agent, db.events);
    await runDraft(store, deps, "d1", 1);
    assert.equal(seen.images, 1);
    assert.deepEqual(seen.starts, []);
    assert.equal(db.row.images?.placed.length, 1);
    assert.ok(nodes(db.docs[0]).includes("image"), "the old step's screenshot is in the doc");
  });
  await Promise.all(runs);
});

test("the visual agent's flag is ai_settings.visualAgent, off unless set", async () => {
  const db = fakeDb({ workspaces: [{ id: "on", ai_settings: { visualAgent: true } }, { id: "off", ai_settings: { writeWithoutReview: true } }, { id: "none", ai_settings: null }] });
  assert.equal(await visualAgentOn(db as never, "on"), true);
  const offs = await Promise.all(["off", "none", "missing"].map((ws) => visualAgentOn(db as never, ws)));
  assert.deepEqual(offs, [false, false, false]);
});

// ─────────────── Add visuals on its own ───────────────
type Started = { runId: string; started: boolean };
/** addVisuals' flag, tasks and start as fakes, recording the tasks taken and given back. */
function addDeps(o: { on?: boolean; refuse?: boolean; start?: () => Promise<Started> } = {}) {
  const seen = { taken: [] as number[], back: 0, starts: [] as unknown[] };
  const deps = {
    on: async () => o.on ?? true,
    take: async (_ws: string, n: number) => {
      seen.taken.push(n);
      if (o.refuse) return { ok: false as const, response: Response.json({ error: "You've used this month's tasks." }, { status: TOO_MANY }) };
      return { ok: true as const, giveBack: async () => void seen.back++ };
    },
    start: async (args: unknown) => {
      seen.starts.push(args);
      return o.start ? o.start() : { runId: "run-new", started: true };
    },
  };
  return { deps, seen };
}
const ask = { workspaceId: WS, docId: DOC, by: "user-1" };

test("POST /api/visuals gives tasks back when a run is already going", async () => {
  const { deps, seen } = addDeps({ start: async () => ({ runId: "run-going", started: false }) });
  assert.deepEqual(await addVisuals(fakeDb() as never, ask, deps), { ok: true, runId: "run-going", started: false });
  assert.deepEqual(seen.taken, [TASK_COST.visuals]);
  assert.equal(seen.back, 1);
  assert.deepEqual(seen.starts, [ask]);
});

test("a new run keeps its tasks", async () => {
  const { deps, seen } = addDeps();
  assert.deepEqual(await addVisuals(fakeDb() as never, ask, deps), { ok: true, runId: "run-new", started: true });
  assert.deepEqual(seen.taken, [TASK_COST.visuals]);
  assert.equal(seen.back, 0);
});

test("a start that fails gives the tasks back and says why in plain words, never the database's", async () => {
  const log = mock.method(console, "error", () => {});
  try {
    const broken = addDeps({ start: async () => Promise.reject(new Error('relation "public.agent_runs" does not exist')) });
    assert.deepEqual(await addVisuals(fakeDb() as never, ask, broken.deps), { ok: false, status: FAILED, error: START_FAILED });
    assert.equal(broken.seen.back, 1);
    assert.equal(log.mock.callCount(), 1, "the real error goes to the log");
  } finally {
    log.mock.restore();
  }
  const empty = addDeps({ start: async () => Promise.reject(new StartError("This article has no text yet. Write it first, then add visuals.")) });
  assert.deepEqual(await addVisuals(fakeDb() as never, ask, empty.deps), { ok: false, status: CONFLICT, error: "This article has no text yet. Write it first, then add visuals." });
  assert.equal(empty.seen.back, 1);
  assert.ok(!isBranded(START_FAILED) && !isBranded(VISUALS_OFF));
});

test("Add visuals is off until ai_settings.visualAgent is on, and a plan that says no starts nothing", async () => {
  const off = addDeps({ on: false });
  assert.deepEqual(await addVisuals(fakeDb() as never, ask, off.deps), { ok: false, status: OFF, error: VISUALS_OFF });
  assert.deepEqual(off.seen.taken, []);
  const full = addDeps({ refuse: true });
  const out = await addVisuals(fakeDb() as never, ask, full.deps);
  assert.ok(!out.ok && "refused" in out && out.refused.status === TOO_MANY, "the plan's own answer comes back to send as it is");
  assert.deepEqual(full.seen.starts, []);
  assert.equal(full.seen.back, 0);
});

test("the route lets editors start a run and anyone in the workspace read it", () => {
  const src = readFileSync(new URL("../src/app/api/visuals/route.ts", import.meta.url), "utf8");
  const post = src.slice(src.indexOf("export async function POST"), src.indexOf("export async function GET"));
  const get = src.slice(src.indexOf("export async function GET"));
  assert.ok(post.includes('requireRole(request, body.workspaceId, "editor")') && post.includes("addVisuals("), post);
  assert.ok(get.includes('requireRole(request, url.searchParams.get("workspaceId"), "viewer")') && get.includes("visualsOf("), get);
});

// ─────────────── MCP and Zippie ───────────────
const DOC_WORDS = 4;
const DOC_ROW = { id: DOC, workspace_id: WS, site_id: SITE, calendar_item_id: ITEM, title: "Sourdough guide", words: DOC_WORDS, meta: {}, source: "mcp", external_id: EXTERNAL, source_url: null, updated_at: "2026-12-13T10:00:00.000Z", created_at: "2026-12-13T10:00:00.000Z", content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Feed the starter daily." }] }] } };
/** A partner's workspace with one brand and one draft. on: the visual agent's flag. */
function world(o: { on?: boolean; runs?: Record<string, unknown>[] } = {}) {
  return fakeDb({
    workspaces: [{ id: WS, ai_settings: { visualAgent: o.on ?? true } }],
    brands: [{ ...BRAND, workspace_id: WS, url: `https://${BRAND.domain}`, logo: "", category: "", prompts: [], daily: true, profile: {}, topics: [], created_by_key: "kp", created_at: "2026-01-01" }],
    sites: [{ id: SITE, workspace_id: WS, brand_id: BRAND.id, domain: BRAND.domain, name: BRAND.name, profile: {} }],
    calendar_items: [{ id: ITEM, site_id: SITE, workspace_id: WS, keyword: "sourdough guide", status: "writing" }],
    docs: [structuredClone(DOC_ROW)],
    agent_runs: o.runs ?? [],
  });
}
const brandKey = (db: FakeDb) => ({ db: db as never, ws: WS, brandId: BRAND.id });
const wsKey = (db: FakeDb) => ({ db: db as never, ws: WS, brandId: null });
let rpcId = 0;
const callTool = async (c: Parameters<typeof handleOne>[0], name: string, args: Record<string, unknown>) => {
  const reply = await handleOne(c, { jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } });
  return reply!.result as { content: { text: string }[]; isError?: boolean; structuredContent?: Record<string, unknown> };
};
/** True when a reply holds any of our own wording (whiteLabel.ts BRANDED). */
const branded = (x: unknown) => isBranded(JSON.stringify(x ?? null));

test("add_visuals is listed for MCP and its brand-key text is white-label", async () => {
  const tool = TOOLS.find((t) => t.name === "add_visuals");
  assert.ok(tool, "add_visuals is an MCP tool");
  assert.equal(tool.tasks, TASK_COST.visuals, "it takes its own tasks, not the usual one per call");
  assert.ok(!isBranded(tool.description) && tool.brandKeyDescription === undefined);
  assert.deepEqual(tool.inputSchema.required, ["draft"]);

  // No queue on this server, so the run can't be queued: both keys get the same plain line, never the server's own.
  const log = mock.method(console, "error", () => {});
  try {
    const replies = [brandKey, wsKey].map(async (key) => {
      const db = world();
      const r = await callTool(key(db), "add_visuals", { draft: EXTERNAL, brand: BRAND.name });
      assert.equal(r.isError, true);
      assert.equal(r.content[0].text, START_FAILED);
      assert.equal(branded(r), false, r.content[0].text);
      assert.equal((db.tables.agent_runs[0] as { status: string }).status, "failed", "the run that couldn't be queued is closed");
    });
    await Promise.all(replies);
  } finally {
    log.mock.restore();
  }
  const off = await callTool(brandKey(world({ on: false })), "add_visuals", { draft: EXTERNAL });
  assert.equal(off.content[0].text, VISUALS_OFF);
  const lost = await callTool(brandKey(world()), "add_visuals", { draft: "no-such-draft" });
  assert.equal(lost.isError, true);
  assert.equal(branded(lost), false, lost.content[0].text);
});

test("get_draft says how the draft's visuals stand", async () => {
  const none = await callTool(brandKey(world()), "get_draft", { draft: EXTERNAL });
  assert.deepEqual(none.structuredContent?.visuals, { status: "none" });
  const run = { id: "run-1", workspace_id: WS, kind: "visuals", doc_id: DOC, status: "done", result: { placed: PLACED, unplaced: 0, notes: NOTES, summary: "" }, created_at: "2026-12-13T11:00:00.000Z" };
  const done = await callTool(brandKey(world({ runs: [run] })), "get_draft", { draft: EXTERNAL });
  assert.deepEqual(done.structuredContent?.visuals, { status: "done", placed: PLACED, notes: NOTES });
  assert.equal(branded(done.content[0].text.split("Feed the starter daily.").join("")), false, "the visuals field names nothing of ours");
});

const zippie = (db: FakeDb, canEdit: boolean) => ({ db: db as never, ws: WS, userId: "user-1", canEdit, threadId: "thread-1", where: { brand: BRAND.name, page: "Drafts", id: DOC, kind: "draft" as const } });
const addTool = () => ZIPPIE_TOOLS.find((t) => t.name === "add_visuals")!;

test("Zippie offers add_visuals only when the workspace has visuals turned on", () => {
  const names = (visuals: boolean) => toolDefs(true, visuals).map((t) => t.name);
  assert.ok(names(true).includes("add_visuals"));
  assert.ok(!names(false).includes("add_visuals"));
  assert.ok(names(false).includes("write_article"), "the other writing tools stay");
  const ask = readFileSync(new URL("../src/lib/ask.ts", import.meta.url), "utf8");
  assert.ok(ask.includes("toolDefs(ctx.canEdit, await visualAgentOn(ctx.db, ctx.ws))"), "each answer reads the workspace's setting");
});

test("Zippie's add_visuals is for editors and finds the draft on screen", async () => {
  assert.ok(addTool(), "add_visuals is a Zippie tool");
  const says = (text: string) => (e: Error) => e.message.includes(text);
  await assert.rejects(addTool().run(zippie(world(), false), {}, () => {}), says("editors"));
  await assert.rejects(addTool().run(zippie(world({ on: false }), true), {}, () => {}), (e: Error) => e.message === VISUALS_OFF);
  await assert.rejects(addTool().run(zippie(world(), true), { doc: "A title no draft has" }, () => {}), says("No draft"));
  // The draft on screen is found with no doc named; with no queue here, the run can't be queued and says so plainly.
  const log = mock.method(console, "error", () => {});
  try {
    const db = world();
    await assert.rejects(addTool().run(zippie(db, true), {}, () => {}), (e: Error) => e.message === START_FAILED);
    assert.equal((db.tables.agent_runs[0] as { doc_id: string }).doc_id, DOC);
  } finally {
    log.mock.restore();
  }
});

// ─────────────── saves that meet the visuals going in ───────────────
test("Zippie's Apply saves only over the copy it read, so it never writes over visuals that went in meanwhile", () => {
  const card = readFileSync(new URL("../src/components/zippie/WriterCards.tsx", import.meta.url), "utf8");
  const apply = card.slice(card.indexOf("async function apply()"), card.indexOf("const list = "));
  assert.ok(apply.includes("saveDocIf(sb, docId, { title: doc.title, content, words: wordsIn(content) }, doc.updated_at)"), "a save that checks the stamp it read");
  assert.ok(!apply.includes("await saveDoc("), "never a plain save");
});

// ─────────────── Adding visuals, where the draft shows ───────────────
const draftLite = { id: "d1", item_id: ITEM, brief_id: "b1", doc_id: DOC, status: "ready", step: "done", error: null, version: 1, words: WORDS, ready_at: "2026-12-13T10:00:00.000Z", updated_at: "2026-12-13T10:00:00.000Z", workspace_id: WS, site_id: SITE };
const STALE_AT = "2026-01-01T00:00:00.000Z"; // long before now: the run's job was lost
const running = { id: "run-1", workspace_id: WS, kind: "visuals", doc_id: DOC, status: "running", result: null, created_at: "2026-12-13T11:00:00.000Z" };

test("a draft whose visuals run went quiet longer than a run can last no longer reads as Adding visuals", async () => {
  const lost = fakeDb({ writer_briefs: [], writer_drafts: [draftLite], agent_runs: [{ ...running, updated_at: STALE_AT }] });
  assert.equal((await writerStates(lost as never, SITE)).get(ITEM)?.draft?.visuals, undefined);
  assert.equal((await writerStateFor(lost as never, ITEM)).draft?.visuals, undefined);
});

test("a draft whose visuals are going in reads as Adding visuals in the Write column and in Zippie", async () => {
  const db = fakeDb({ writer_briefs: [], writer_drafts: [draftLite], agent_runs: [running] });
  assert.equal((await writerStates(db as never, SITE)).get(ITEM)?.draft?.visuals, "running");
  assert.equal((await writerStateFor(db as never, ITEM)).draft?.visuals, "running");
  const quiet = fakeDb({ writer_briefs: [], writer_drafts: [draftLite], agent_runs: [{ ...running, status: "done" }] });
  assert.equal((await writerStates(quiet as never, SITE)).get(ITEM)?.draft?.visuals, undefined);

  const piece = world({ runs: [running] });
  piece.tables.writer_drafts = [draftLite];
  const status = await pieceStatus(piece as never, WS, ITEM);
  assert.deepEqual([status?.draft?.status, status?.draft?.busy], ["Adding visuals", true]);
  const after = world({ runs: [{ ...running, status: "done", result: { placed: PLACED, notes: NOTES } }] });
  after.tables.writer_drafts = [draftLite];
  assert.deepEqual([(await pieceStatus(after as never, WS, ITEM))?.draft?.status, (await pieceStatus(after as never, WS, ITEM))?.draft?.busy], ["ready", false]);
});

// ─────────────── Autopilot, Write draft's own run, and partners' counts ───────────────
const THREAD = "thread-autopilot";
/** An Autopilot piece whose draft is ready: its publish waits on the mark in calendar_items.extra (writerPublish.ts). */
function autopilot(runs: Record<string, unknown>[]) {
  const db = world({ runs });
  db.tables.writer_drafts = [{ ...draftLite, styled: null }];
  db.tables.calendar_items = [{ id: ITEM, site_id: SITE, workspace_id: WS, keyword: "sourdough guide", status: "writing", extra: { publish_after: "draft", autopilot_thread: THREAD } }];
  return db;
}
/** Autopilot's mark, and the lines it left in its chat: the mark is cleared and a line added when the draft is sent. */
const sendState = (db: FakeDb) => [(db.tables.calendar_items[0].extra as Record<string, unknown>).publish_after ?? null, (db.tables.ask_messages ?? []).length];

test("Autopilot holds a draft's publish while the visual agent run Write draft started is going", async () => {
  const going = autopilot([{ ...running, draft_id: "d1" }]);
  await autopilotAfterDraft(going as never, "d1");
  assert.deepEqual(sendState(going), ["draft", 0], "the run sends it when it ends (visuals/server.ts)");
  // With no run of its own going (flag off, a run that ended, or one a person started), it's sent at once, as before.
  const sends = [[{ ...running, draft_id: "d1", status: "failed" }], [running], []].map(async (runs) => {
    const db = autopilot(runs);
    await autopilotAfterDraft(db as never, "d1");
    assert.deepEqual(sendState(db), [null, 1]);
  });
  await Promise.all(sends);
});

test("Write draft's run that can't start fails the turn, so the job tries again with the text kept", async () => {
  const { db, store } = memory();
  const { deps } = draftDeps(true, db.events);
  const down = { on: async () => true, start: async () => Promise.reject(new Error("Queue: down")) };
  await assert.rejects(runDraft(store, { ...deps, visuals: down }, "d1", 1), { message: "Queue: down" });
  assert.deepEqual([db.row.status, db.row.doc_id, db.events], ["generating", null, ["saveDoc"]], "not ready, so the job's retry runs the turn again");
  assert.deepEqual(await runDraft(store, deps, "d1", 1), { state: "done" });
  assert.deepEqual(db.events, ["saveDoc", "saveDoc", "start", "ready"], "the retry saves the same doc and starts the run, at no extra tasks");
});

test("the server's start for Write draft throws a server error for the job to retry, and only logs an article it can't use", async () => {
  const log = mock.method(console, "error", () => {});
  const args = { workspaceId: WS, docId: DOC, draftId: "d1" };
  try {
    // No queue on this server: the run can't be queued.
    const db = world();
    await assert.rejects(draftVisuals(db as never).start(args), (e: Error) => !(e instanceof StartError));
    assert.equal((db.tables.agent_runs[0] as { status: string }).status, "failed", "the run that couldn't be queued is closed, so the retry starts afresh");
    assert.equal(log.mock.callCount(), 0);
    const gone = world();
    gone.tables.docs = [];
    await draftVisuals(gone as never).start(args);
    assert.equal(log.mock.callCount(), 1, "a deleted or empty article can't take visuals: the draft is ready as written");
  } finally {
    log.mock.restore();
  }
});

const QUEUED_JOB = 1;
const MISSING = 404;
/** A server with a job queue: the queue's one call is answered, and every other admin call finds nothing, as before its migration. */
function queueOnline(t: TestContext) {
  const env: Record<string, string> = { SUPABASE_URL: "https://db.example.test", SUPABASE_SECRET_KEY: "test-secret" };
  const before = Object.keys(env).map((k) => [k, process.env[k]] as const);
  Object.assign(process.env, env);
  t.after(() => before.forEach(([k, v]) => (v === undefined ? Reflect.deleteProperty(process.env, k) : Object.assign(process.env, { [k]: v }))));
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/rpc/enqueue_job")) return Response.json(QUEUED_JOB);
    return Response.json({ message: `${path} is not in this test`, code: "PGRST202" }, { status: MISSING });
  });
}
const brandCounts = (db: FakeDb) => db.rpcs.filter((r) => r.name === "add_brand_tasks").map((r) => r.args.p_n);

test("a brand key's add_visuals that starts a run counts its tasks on the brand, for the partner's report", async (t) => {
  queueOnline(t);
  const fresh = world();
  const r = await callTool(brandKey(fresh), "add_visuals", { draft: EXTERNAL });
  assert.ok(!r.isError, r.content[0].text);
  assert.equal(r.structuredContent?.started, true);
  assert.deepEqual(brandCounts(fresh), [TASK_COST.visuals]);
  // A run already going takes no tasks, and a workspace key's calls aren't a brand's.
  const going = world({ runs: [running] });
  const again = await callTool(brandKey(going), "add_visuals", { draft: EXTERNAL });
  assert.equal(again.structuredContent?.started, false);
  assert.deepEqual(brandCounts(going), []);
  const own = world();
  assert.equal((await callTool(wsKey(own), "add_visuals", { draft: EXTERNAL })).structuredContent?.started, true);
  assert.deepEqual(brandCounts(own), []);
});
