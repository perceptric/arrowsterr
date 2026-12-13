// The visual agent's server side (src/lib/visuals/server.ts): starting a run on an article, running it turn by turn as
// an agent_run job, and putting what it made into the latest copy of the article when it ends.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { test } from "node:test";
import type { Block, Message, ModelReply } from "../src/lib/agent/types.ts";
import type { PmNode } from "../src/lib/docHtml.ts";
import type { Placement } from "../src/lib/visuals/types.ts";
import { DEFAULT_KIT } from "../src/lib/brandKit.ts";
import { fakeDb, type FakeDb } from "./fakeDb.ts";
import { withStorage } from "./fakeStorage.ts";

["SUPABASE_SECRET_KEY", "APP_URL"].forEach((k) => delete process.env[k]);
globalThis.fetch = (() => Promise.reject(new Error("no network in tests"))) as typeof fetch;
register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { agentRunJob, closeStaleRuns, finishVisuals, shotQueue, startVisuals, visualRequest, visualsOf } = await import("../src/lib/visuals/server.ts");
const { visualTools } = await import("../src/lib/visuals/tools.ts");
const { WAIT_S } = await import("../src/lib/agent/limits.ts");

const WS = "11111111-1111-4111-8111-111111111111";
const SITE = "site-1";
const DOC = "doc-1";
const JOB_ID = 7;
const RUN_ATTEMPTS = 6;
const HEADINGS = 2;
const H2 = 2;
const WORDS = 20;
const MODEL_ERRORS = 3; // MAX_ERRORS: three model errors in a row end the run
const TITLE = "How to set up Intercom Fin";
const OLD_IMAGE = "https://img/old-featured.webp";
const FEATURED_URL = "https://img/run/0.webp";
const DRAW_URL = "https://img/run/1.webp";
const DRAW_W = 1600;
const DRAW_H = 900;
const FAILED_NOTE = "Visuals couldn't be finished. Run Add visuals again.";
const CHANGED = "The article changed while the visuals were going in. Trying again.";
const RULES_NOTE = "Add a screenshot of the rules page: it needs a login.";
const SUMMARY = "Nothing to picture: a how-to with no tools.";
const MAX_TOKENS = 16_000;
const LONG_AGO = "2026-01-01T00:00:00.000Z";
const RULES_HEADING = 5; // "Write the rules" once a person added a section above it
const TWO = 2;

const p = (text: string): PmNode => ({ type: "paragraph", content: [{ type: "text", text }] });
const h = (level: number, text: string): PmNode => ({ type: "heading", attrs: { level }, content: [{ type: "text", text }] });
const CONTENT: PmNode = {
  type: "doc",
  content: [p("Fin answers support questions."), h(H2, "Turn on Fin"), p("Open the settings and press Turn on."), h(H2, "Write the rules"), p("Add rules for refunds.")],
};

type Row = Record<string, unknown>;
const world = (meta: Row = {}) =>
  fakeDb({
    docs: [{ id: DOC, workspace_id: WS, site_id: SITE, calendar_item_id: null, title: TITLE, content: structuredClone(CONTENT), words: WORDS, meta, updated_at: "2026-12-13T10:00:00.000Z" }],
    sites: [{ id: SITE, workspace_id: WS, brand_id: null }],
  });

const docOf = (db: FakeDb) => db.tables.docs[0] as Row & { content: PmNode; meta: Row };
const runOf = (db: FakeDb) => db.tables.agent_runs[0] as Row & { id: string; status: string; state: { placements: Placement[]; notes: unknown[] } };
const blocks = (db: FakeDb) => docOf(db).content.content ?? [];
const types = (db: FakeDb) => blocks(db).map((b) => b.type);
const images = (db: FakeDb) => blocks(db).filter((b) => b.type === "image");
/** A visual note's text: the note node holds inline text (writerNodes.ts Note: content "inline*"). */
const noteText = (b: PmNode) => (b.content ?? []).map((x) => x.text).join("");
const notesWith = (db: FakeDb, text: string) => blocks(db).filter((b) => b.type === "note" && noteText(b) === text);

const call = (id: string, name: string, input: Row): Block => ({ type: "tool_use", id, name, input });
const reply = (...content: Block[]): ModelReply => ({ content, stop_reason: "tool_use", cost: 0 });

/** The model, the queue and the clock a job uses, as recording fakes. The model answers from a script. */
function fakeEnv(script: (ModelReply | Error)[] = []) {
  const calls = {
    model: [] as { system: string; messages: Message[] }[],
    enqueue: [] as unknown[][],
    finish: [] as number[],
    retry: [] as { id: number; seconds: number; count: boolean }[],
  };
  const env = {
    model: async (system: string, _tools: unknown, messages: Message[]) => {
      calls.model.push({ system, messages: structuredClone(messages) });
      const next = script.shift();
      if (!next) throw new Error("The model has no reply left in the script.");
      if (next instanceof Error) throw next;
      return next;
    },
    enqueue: async (...args: unknown[]) => {
      calls.enqueue.push(args);
      return 1;
    },
    queue: {
      finish: async (id: number) => void calls.finish.push(id),
      retry: async (id: number, _why: string, seconds: number, opts: { count: boolean }) => void calls.retry.push({ id, seconds, count: opts.count }),
    },
    now: Date.now,
  };
  return { env, calls };
}

const job = (runId: string) => ({ id: JOB_ID, kind: "agent_run" as const, key: `agent_run:${runId}`, workspace_id: WS, payload: { runId }, attempts: 1, max_attempts: RUN_ATTEMPTS });
const start = (db: FakeDb, env: ReturnType<typeof fakeEnv>["env"]) => startVisuals(db as never, { workspaceId: WS, docId: DOC }, env as never);
const turn = (db: FakeDb, runId: string, env: ReturnType<typeof fakeEnv>["env"]) => agentRunJob(db as never, job(runId), env as never);

/** A placement the run recorded for a part of CONTENT (p1 "Turn on Fin" is heading 0, p2 "Write the rules" heading 1). */
const placed = (part: "p1" | "p2"): Placement => {
  const text = part === "p1" ? "Turn on Fin" : "Write the rules";
  return {
    visual: { id: "v1", kind: "screenshot", src: "https://img/shot.webp", width: DRAW_W, height: DRAW_H, url: "https://intercom.com/fin" },
    part: { id: part, level: H2, text, index: part === "p1" ? 0 : 1, parents: [] },
    where: { at: "top" },
    alt: "Fin settings with the Turn on button",
    caption: "Intercom Fin settings, December 2026",
  };
};

test("startVisuals makes one run per doc and queues the job", async () => {
  const db = world({ image: OLD_IMAGE });
  const { env, calls } = fakeEnv();
  const first = await start(db, env);
  const again = await start(db, env);
  assert.equal(first.started, true);
  assert.deepEqual(again, { runId: first.runId, started: false });
  assert.equal(db.tables.agent_runs.length, 1);
  assert.deepEqual(calls.enqueue, [["agent_run", { runId: first.runId }, { workspaceId: WS, key: `agent_run:${first.runId}`, maxAttempts: RUN_ATTEMPTS }]]);
  const run = runOf(db);
  assert.equal(run.status, "running");
  assert.equal(run.doc_id, DOC);
  assert.equal(run.kind, "visuals");
  // The parts as the map names them, kept for the whole run: a later place, note or read_part means these.
  const parts = [
    { id: "p0", level: 0, text: "intro", index: -1, parents: [] },
    { id: "p1", level: H2, text: "Turn on Fin", index: 0, parents: [] },
    { id: "p2", level: H2, text: "Write the rules", index: 1, parents: [] },
  ];
  assert.deepEqual(run.state, { placements: [], notes: [], renders: 0, takes: {}, visuals: {}, headingCount: HEADINGS, parts });
  const messages = run.messages as Message[];
  assert.equal(messages.length, 1);
  assert.equal(messages[0].role, "user");
  assert.ok(String(messages[0].content).includes('p1  H2 "Turn on Fin"'));
  assert.ok(String(messages[0].content).includes("Add rules for refunds."));
});

test("startVisuals queues the featured image only when meta.image is empty", async () => {
  const bare = world();
  const { runId } = await start(bare, fakeEnv().env);
  const rows = bare.tables.writer_images ?? [];
  assert.equal(rows.length, 1);
  assert.equal(rows[0].run_id, runId);
  assert.equal(rows[0].n, 0);
  assert.equal(rows[0].version, 0);
  assert.equal(rows[0].kind, "featured");
  assert.equal(rows[0].status, "queued");
  assert.equal(rows[0].draft_id, null);
  assert.ok(String(rows[0].html).includes(TITLE));

  const withImage = world({ image: OLD_IMAGE });
  await start(withImage, fakeEnv().env);
  assert.equal((withImage.tables.writer_images ?? []).length, 0);
});

test("finishVisuals saves the old copy to doc_versions and applies placements", async () => {
  const db = world({ image: OLD_IMAGE });
  const { runId } = await start(db, fakeEnv().env);
  runOf(db).state.placements.push(placed("p1"));
  await finishVisuals(db as never, runOf(db) as never, "done");

  assert.equal(db.tables.doc_versions.length, 1);
  assert.equal(db.tables.doc_versions[0].doc_id, DOC);
  assert.equal(db.tables.doc_versions[0].reason, "visuals");
  assert.deepEqual(db.tables.doc_versions[0].content, CONTENT);
  assert.deepEqual(types(db), ["paragraph", "heading", "image", "paragraph", "heading", "paragraph"]);
  assert.equal(images(db)[0].attrs?.visualId, `${runId}-v1`);
  assert.equal(images(db)[0].attrs?.alt, "Fin settings with the Turn on button");
  assert.equal(docOf(db).meta.image, OLD_IMAGE);
  assert.equal(runOf(db).status, "done");
  assert.deepEqual(runOf(db).result, { placed: 1, unplaced: 0, notes: 0, summary: "" });
});

test("finishVisuals keeps a person's edit made during the run", async () => {
  const db = world({ image: OLD_IMAGE });
  await start(db, fakeEnv().env);
  runOf(db).state.placements.push(placed("p2"));
  // While the run works, a person adds a section above and changes a sentence.
  const edited = blocks(db);
  edited.splice(1, 0, h(H2, "Before you start"), p("You need an Intercom plan."));
  edited[edited.length - 1] = p("Add rules for refunds and returns.");
  await finishVisuals(db as never, runOf(db) as never, "done");

  assert.deepEqual(types(db), ["paragraph", "heading", "paragraph", "heading", "paragraph", "heading", "image", "paragraph"]);
  assert.equal(noteText(blocks(db)[RULES_HEADING]), "Write the rules");
  assert.ok(JSON.stringify(docOf(db).content).includes("You need an Intercom plan."));
  assert.ok(JSON.stringify(docOf(db).content).includes("refunds and returns"));
  assert.ok(JSON.stringify(db.tables.doc_versions[0].content).includes("refunds and returns"));
});

test("a retried finish adds no visual or note twice", async () => {
  const db = world({ image: OLD_IMAGE });
  await start(db, fakeEnv().env);
  runOf(db).state.placements.push(placed("p1"));
  runOf(db).state.notes.push({ part: { id: "p2", level: H2, text: "Write the rules", index: 1, parents: [] }, text: RULES_NOTE });
  await finishVisuals(db as never, runOf(db) as never, "failed");
  // The job died after saving the article and before closing the run, so the next try finishes again.
  runOf(db).status = "running";
  await finishVisuals(db as never, runOf(db) as never, "failed");

  assert.equal(images(db).length, 1);
  assert.equal(notesWith(db, RULES_NOTE).length, 1);
  assert.equal(notesWith(db, FAILED_NOTE).length, 1);
  assert.equal(runOf(db).status, "failed");
  assert.equal(db.tables.doc_versions.length, 1, "one History copy");
});

test("a finish tried again after the article changed keeps one History copy", async () => {
  const db = world({ image: OLD_IMAGE });
  await start(db, fakeEnv().env);
  runOf(db).state.placements.push(placed("p1"));
  // A person saves the article just as the visuals go in: the first try meets their save, and the job tries again.
  const touched = { saved: false };
  const personSaves = {
    ...db,
    from: (table: string) => {
      if (table === "doc_versions" && !touched.saved) {
        touched.saved = true;
        docOf(db).updated_at = new Date().toISOString();
      }
      return db.from(table);
    },
  };
  await assert.rejects(finishVisuals(personSaves as never, runOf(db) as never, "done"), { message: CHANGED });
  await finishVisuals(db as never, runOf(db) as never, "done");

  assert.equal(images(db).length, 1);
  assert.equal(runOf(db).status, "done");
  assert.equal(db.tables.doc_versions.length, 1, "one History copy");
});

test("a how-to with no tools finishes with zero screenshots and a featured image", async () => {
  const db = world();
  const { env, calls } = fakeEnv([reply(call("t1", "finish", { summary: SUMMARY }))]);
  const { runId } = await start(db, env);

  await turn(db, runId, env);
  // The model is done, but the featured image is still being made: the run waits for it without using an attempt.
  assert.deepEqual(calls.retry, [{ id: JOB_ID, seconds: WAIT_S, count: false }]);
  assert.equal(runOf(db).status, "running");

  Object.assign(db.tables.writer_images[0], { status: "done", public_url: FEATURED_URL, width: DRAW_W, height: DRAW_H });
  await turn(db, runId, env);
  assert.deepEqual(calls.finish, [JOB_ID]);
  assert.equal(calls.model.length, 1);
  assert.ok(calls.model[0].system.includes("<skill>"));
  assert.equal(images(db).length, 0);
  assert.equal(docOf(db).meta.image, FEATURED_URL);
  assert.equal(docOf(db).meta.imageAlt, TITLE);
  assert.equal(runOf(db).status, "done");
  assert.deepEqual(runOf(db).result, { placed: 0, unplaced: 0, notes: 0, summary: SUMMARY });
});

test("part ids mean the parts of the map the agent read, even after a person adds a heading", async () => {
  const db = world({ image: OLD_IMAGE });
  const shot = { id: "v1", kind: "screenshot", src: "https://img/rules.webp", width: DRAW_W, height: DRAW_H };
  const { env } = fakeEnv([
    reply(call("r", "read_part", { part: "p2" })),
    reply(call("pl", "place", { visual: "v1", part: "p2", where: "top", alt: "The rules page", caption: "Fin rules, December 2026" }), call("n", "note", { part: "p1", text: RULES_NOTE }), call("f", "finish", { summary: "Placed one." })),
  ]);
  const { runId } = await start(db, env);
  runOf(db).state.visuals = { v1: shot };
  // While the run works, a person adds a section at the top: in the article now, p2 would be "Turn on Fin".
  blocks(db).splice(1, 0, h(H2, "Before you start"), p("You need an Intercom plan."));
  await turn(db, runId, env);

  const results = (runOf(db).messages as Message[]).flatMap((m) => (typeof m.content === "string" ? [] : m.content));
  assert.equal(results.find((b) => b.tool_use_id === "r")?.content, "Add rules for refunds.", "read_part p2 read the rules part");
  assert.deepEqual(types(db), ["paragraph", "heading", "paragraph", "heading", "note", "paragraph", "heading", "image", "paragraph"]);
  const at = (text: string) => blocks(db).findIndex((b) => noteText(b) === text);
  assert.equal(at("Write the rules") + 1, types(db).indexOf("image"), "the image is under Write the rules");
  assert.equal(at("Turn on Fin") + 1, at(RULES_NOTE), "the note is at the top of Turn on Fin");
});

test("a drawing pauses the run for the worker, then lands under its heading", async () => {
  const db = world({ image: OLD_IMAGE });
  const spec = {
    title: "Turn on Fin",
    subtitle: "",
    source: "",
    items: [
      { label: "Open the settings", text: "Go to the Fin settings page.", value: "" },
      { label: "Press Turn on", text: "Fin starts answering at once.", value: "" },
    ],
    columns: [],
    highlight: "",
  };
  const { env, calls } = fakeEnv([
    reply(call("d1", "draw", { kind: "steps", spec })),
    reply(call("pl", "place", { visual: "v1", part: "p1", where: "top", alt: "The two steps to turn on Fin", caption: "How to turn on Fin" }), call("f", "finish", { summary: "Added the steps." })),
  ]);
  const { runId } = await start(db, env);

  await turn(db, runId, env);
  assert.deepEqual(calls.retry, [{ id: JOB_ID, seconds: WAIT_S, count: false }]);
  const row = db.tables.writer_images[0];
  assert.deepEqual([row.run_id, row.n, row.version, row.kind, row.status], [runId, 1, 0, "steps", "queued"]);
  assert.ok(String(row.html).includes("Press Turn on"));

  Object.assign(row, { status: "done", public_url: DRAW_URL, width: DRAW_W, height: DRAW_H });
  await turn(db, runId, env);
  assert.deepEqual(calls.finish, [JOB_ID]);
  assert.ok(JSON.stringify(calls.model[1].messages.at(-1)).includes(DRAW_URL));
  assert.deepEqual(types(db), ["paragraph", "heading", "image", "paragraph", "heading", "paragraph"]);
  assert.deepEqual(images(db)[0].attrs, { src: DRAW_URL, alt: "The two steps to turn on Fin", title: "How to turn on Fin", caption: "How to turn on Fin", visualId: `${runId}-v1`, width: DRAW_W, height: DRAW_H });
  assert.deepEqual(runOf(db).result, { placed: 1, unplaced: 0, notes: 0, summary: "Added the steps." });
});

test("a failed run applies what was placed and adds the 'run Add visuals again' note", async () => {
  const db = world({ image: OLD_IMAGE });
  const down = () => new Error("overloaded");
  const { env, calls } = fakeEnv(Array.from({ length: MODEL_ERRORS }, down));
  const { runId } = await start(db, env);
  runOf(db).state.placements.push(placed("p2"));

  await Array.from({ length: MODEL_ERRORS }).reduce<Promise<void>>(async (done) => {
    await done;
    await turn(db, runId, env);
  }, Promise.resolve());
  assert.equal(calls.retry.length, MODEL_ERRORS - 1);
  assert.deepEqual(calls.finish, [JOB_ID]);
  assert.equal(runOf(db).status, "failed");
  assert.deepEqual(types(db), ["paragraph", "heading", "paragraph", "heading", "image", "paragraph", "note"]);
  assert.equal(notesWith(db, FAILED_NOTE).length, 1);
});

test("visualsOf says whether the doc has no run, a running one, or a finished one with its counts", async () => {
  const db = world({ image: OLD_IMAGE });
  assert.deepEqual(await visualsOf(db as never, DOC), { status: "none" });
  await start(db, fakeEnv().env);
  assert.deepEqual(await visualsOf(db as never, DOC), { status: "running" });
  runOf(db).state.placements.push(placed("p1"));
  runOf(db).state.notes.push({ part: { id: "p2", level: H2, text: "Write the rules", index: 1, parents: [] }, text: RULES_NOTE });
  await finishVisuals(db as never, runOf(db) as never, "done");
  assert.deepEqual(await visualsOf(db as never, DOC), { status: "done", placed: 1, notes: 1 });
});


/** The db as it is when another start saves its run just before ours: our insert meets agent_runs_one_running_idx. */
const racing = (db: FakeDb, winner: Row) => ({
  ...db,
  from: (table: string) => {
    const q = db.from(table);
    if (table !== "agent_runs") return q;
    const conflict = { data: null, error: { message: 'duplicate key value violates unique constraint "agent_runs_one_running_idx"', code: "23505" } };
    return Object.assign(q, {
      insert: () => ({
        select: () => ({
          single: async () => {
            await db.from("agent_runs").insert(winner);
            return conflict;
          },
        }),
      }),
    });
  },
});

test("a start that loses the race to the unique index returns the running run", async () => {
  const db = world({ image: OLD_IMAGE });
  const winner = { id: "run-winner", workspace_id: WS, kind: "visuals", doc_id: DOC, status: "running", updated_at: new Date().toISOString() };
  const { env, calls } = fakeEnv();
  const out = await start(racing(db, winner) as never, env);
  assert.deepEqual(out, { runId: "run-winner", started: false });
  assert.deepEqual(calls.enqueue, []);
  assert.deepEqual(db.tables.agent_runs.map((r) => r.id), ["run-winner"]);
});

test("a start that fails after its run is saved closes the run, so the next start works", async () => {
  const db = world();
  const { env } = fakeEnv();
  const queueDown = {
    ...env,
    enqueue: async () => {
      throw new Error("The queue is down.");
    },
  };
  await assert.rejects(start(db, queueDown), { message: "The queue is down." });
  assert.equal(runOf(db).status, "failed");
  const again = await start(db, fakeEnv().env);
  assert.equal(again.started, true);
  assert.equal(db.tables.agent_runs.filter((r) => r.status === "running").length, 1);
});

test("a running run that went quiet longer than a run can last is closed and a new one starts", async () => {
  const db = world({ image: OLD_IMAGE });
  const { env, calls } = fakeEnv();
  const first = await start(db, env);
  Object.assign(runOf(db), { created_at: LONG_AGO, updated_at: LONG_AGO });
  const second = await start(db, env);
  assert.equal(second.started, true);
  assert.notEqual(second.runId, first.runId);
  assert.equal(runOf(db).status, "failed");
  assert.equal(calls.enqueue.length, HEADINGS);
  assert.deepEqual(await visualsOf(db as never, DOC), { status: "running" });
});

test("the model request leaves room to think, sets the effort and caches the system and tools", () => {
  const body = visualRequest("claude-sonnet-5-5", "rules", visualTools(), [{ role: "user", content: "map" }]);
  assert.equal(body.max_tokens, MAX_TOKENS);
  assert.deepEqual(body.output_config, { effort: "medium" });
  assert.deepEqual(body.tools?.at(-1)?.cache_control, { type: "ephemeral" });
  assert.deepEqual(body.system, [{ type: "text", text: "rules", cache_control: { type: "ephemeral" } }]);
});

test("the model request caches the transcript up to its last block, and leaves the run's messages as they were", () => {
  const map: Message = { role: "user", content: "map" };
  const transcript: Message[] = [map, { role: "assistant", content: [call("r", "read_part", { part: "p1" })] }, { role: "user", content: [{ type: "tool_result", tool_use_id: "r", content: "text" }] }];
  const before = structuredClone(transcript);
  const sent = visualRequest("claude-sonnet-5-5", "rules", visualTools(), transcript).messages as unknown as Message[];
  assert.deepEqual((sent.at(-1)?.content as Block[]).at(-1), { type: "tool_result", tool_use_id: "r", content: "text", cache_control: { type: "ephemeral" } });
  assert.equal(JSON.stringify(sent).split("cache_control").length, TWO, "one breakpoint in the transcript");
  assert.deepEqual(transcript, before);
  const first = visualRequest("claude-sonnet-5-5", "rules", visualTools(), [map]).messages;
  assert.deepEqual(first, [{ role: "user", content: [{ type: "text", text: "map", cache_control: { type: "ephemeral" } }] }]);
});

test("an error from the visuals server never names the app", async () => {
  const db = world();
  // Before 108 has run, agent_runs is missing.
  const missing = { data: null, error: { message: 'relation "public.agent_runs" does not exist' } };
  const unready: Record<string, () => unknown> = { select: () => unready, eq: () => unready, limit: () => unready, maybeSingle: async () => missing };
  const before108 = { ...db, from: (table: string) => (table === "agent_runs" ? unready : db.from(table)) };
  await assert.rejects(start(before108 as never, fakeEnv().env), (e: Error) => e.message.includes("still being set up") && !e.message.toLowerCase().includes("arrowsterr"));
  const source = ["server.ts", "serverRows.ts"].map((f) => readFileSync(new URL(`../src/lib/visuals/${f}`, import.meta.url), "utf8")).join("\n");
  assert.ok(!source.toLowerCase().includes("arrowsterr"));
});

// ─────────────── the screenshot cache ───────────────

const SHOT_URL = "https://intercom.com/fin";
const SHOT_FOCUS = "Fin settings";
const SHOT_W = 1440;
const SHOT_H = 1100;
const FIRST_TAKE = new Uint8Array([1, 1, 1]);
const LATER_TAKE = new Uint8Array([2, 2, 2]);
const SHOT_N = 2; // the run's first shot is n 1; the cached one comes next
const RUN_VERSION = 0;
const brandOf = (primary: string) => ({ ...DEFAULT_KIT, colors: { ...DEFAULT_KIT.colors, primary } });
const BRAND_A = brandOf("#123456");
const BRAND_B = brandOf("#654321");

type Shot = { rowId?: string; cached?: { src: string; width: number; height: number; title: string; focusFound: boolean } };
const imageRow = (db: FakeDb, id: string) => db.tables.writer_images.find((r) => String(r.id) === id) as Row & { cache_key: string };
const sharedFile = (key: string) => `doc-images/shots/${key}.webp`;

/** What the worker leaves behind when it has taken a run's queued shot: the shared file and its page_shots row. */
function cacheTake(db: FakeDb & { files: Record<string, Uint8Array> }, rowId: string, bytes: Uint8Array) {
  const key = imageRow(db, rowId).cache_key;
  db.files[sharedFile(key)] = bytes;
  db.tables.page_shots = [
    ...(db.tables.page_shots ?? []).filter((r) => r.key !== key),
    { key, path: `shots/${key}.webp`, width: SHOT_W, height: SHOT_H, page_title: "Fin", final_url: SHOT_URL, focus_found: true, taken_at: new Date().toISOString() },
  ];
  return key;
}

test("a cached screenshot is copied into the run's own folder, so a later take of the page never changes it", async () => {
  const db = withStorage(world({ image: OLD_IMAGE }));
  const { runId } = await start(db, fakeEnv().env);
  const run = { id: runId, workspace_id: WS };
  const queue = shotQueue(db as never, run, async () => null, Date.now);
  const first = (await queue(SHOT_URL, SHOT_FOCUS)) as Shot;
  const key = cacheTake(db, String(first.rowId), FIRST_TAKE);

  const again = (await queue(SHOT_URL, SHOT_FOCUS)) as Shot;
  const own = `${WS}/${runId}/${RUN_VERSION}/${SHOT_N}.webp`;
  assert.equal(again.cached?.src, `https://storage.test/doc-images/${own}`);
  assert.deepEqual([again.cached?.width, again.cached?.height, again.cached?.focusFound], [SHOT_W, SHOT_H, true]);
  const row = db.tables.writer_images.find((r) => r.n === SHOT_N);
  assert.deepEqual([row?.status, row?.path, row?.kind, row?.cache_key], ["done", own, "screenshot", key]);

  cacheTake(db, String(first.rowId), LATER_TAKE); // another run takes the page again
  assert.deepEqual(db.files[`doc-images/${own}`], FIRST_TAKE);
});

test("the cache key carries the frame's brand: one workspace's framed shot is never another's", async () => {
  const db = withStorage(world({ image: OLD_IMAGE }));
  const { runId } = await start(db, fakeEnv().env);
  const run = { id: runId, workspace_id: WS };
  const branded = (kit: typeof BRAND_A) => shotQueue(db as never, run, async () => kit, Date.now);
  const a = (await branded(BRAND_A)(SHOT_URL, SHOT_FOCUS)) as Shot;
  const keyA = cacheTake(db, String(a.rowId), FIRST_TAKE);

  const b = (await branded(BRAND_B)(SHOT_URL, SHOT_FOCUS)) as Shot;
  assert.ok(b.rowId, "the other brand's shot is taken again, in its own frame");
  assert.notEqual(imageRow(db, String(b.rowId)).cache_key, keyA);
  assert.ok((await branded(BRAND_A)(SHOT_URL, SHOT_FOCUS) as Shot).cached, "the same brand gets the cached shot");
});

// ─────────────── Autopilot's publish, held for the visuals ───────────────
const DRAFT = "draft-1";
const ITEM = "item-1";
const THREAD = "thread-1";
/** A run's article that Autopilot marked to send on when its draft is done (writerPublish.ts publishAfterDraft). */
const autopilot = () => {
  const db = world({ image: OLD_IMAGE });
  db.tables.writer_drafts = [{ id: DRAFT, item_id: ITEM, doc_id: DOC, workspace_id: WS, styled: null }];
  db.tables.calendar_items = [{ id: ITEM, keyword: "fin setup", extra: { publish_after: "draft", autopilot_thread: THREAD } }];
  return db;
};
/** Autopilot's mark, and the lines it left in its chat: the mark is cleared and a line added when the draft is sent. */
const sendState = (db: FakeDb) => [(db.tables.calendar_items[0].extra as Row).publish_after ?? null, (db.tables.ask_messages ?? []).length];
const startFor = (db: FakeDb, env: ReturnType<typeof fakeEnv>["env"], draftId?: string) => startVisuals(db as never, { workspaceId: WS, docId: DOC, draftId }, env as never);

test("a run Write draft started sends Autopilot's held publish when it ends, done or failed", async () => {
  const done = autopilot();
  await startFor(done, fakeEnv().env, DRAFT);
  assert.deepEqual(sendState(done), ["draft", 0], "starting the run sends nothing");
  runOf(done).state.placements.push(placed("p1"));
  await finishVisuals(done as never, runOf(done) as never, "done");
  assert.deepEqual(sendState(done), [null, 1], "sent with its visuals in");
  assert.equal(images(done).length, 1);

  const failed = autopilot();
  const { env } = fakeEnv(Array.from({ length: MODEL_ERRORS }, () => new Error("overloaded")));
  const { runId } = await startFor(failed, env, DRAFT);
  await Array.from({ length: MODEL_ERRORS }).reduce<Promise<void>>(async (turned) => {
    await turned;
    await turn(failed, runId, env);
  }, Promise.resolve());
  assert.equal(runOf(failed).status, "failed");
  assert.deepEqual(sendState(failed), [null, 1], "a failed run still sends the article, as it is");

  // A run a person started with Add visuals has no draft waiting on it.
  const own = autopilot();
  await startFor(own, fakeEnv().env);
  await finishVisuals(own as never, runOf(own) as never, "done");
  assert.deepEqual(sendState(own), ["draft", 0]);
});

// ─────────────── a run that lost its job ───────────────
/** The run as a lost job leaves it: still running, and quiet for longer than a run can last. */
const goQuiet = (db: FakeDb) => Object.assign(runOf(db), { created_at: LONG_AGO, updated_at: LONG_AGO });

test("a run quiet longer than a run can last reads as failed, not as still adding visuals", async () => {
  const db = world({ image: OLD_IMAGE });
  await start(db, fakeEnv().env);
  assert.deepEqual(await visualsOf(db as never, DOC), { status: "running" });
  goQuiet(db);
  assert.deepEqual(await visualsOf(db as never, DOC), { status: "failed", placed: 0, notes: 0 });
});

test("closing a stale run sends Autopilot's held publish, unless Write draft starts the draft's run again", async () => {
  const pressed = autopilot();
  await startFor(pressed, fakeEnv().env, DRAFT);
  goQuiet(pressed);
  await startFor(pressed, fakeEnv().env); // a person presses Add visuals
  assert.equal(runOf(pressed).status, "failed");
  assert.deepEqual(sendState(pressed), [null, 1]);

  const rewritten = autopilot();
  await startFor(rewritten, fakeEnv().env, DRAFT);
  goQuiet(rewritten);
  await startFor(rewritten, fakeEnv().env, DRAFT);
  assert.deepEqual(sendState(rewritten), ["draft", 0], "the new run holds the publish until it ends");
});

test("a run already closed still sends a held publish when it is finished or its job comes back", async () => {
  const finished = autopilot();
  await startFor(finished, fakeEnv().env, DRAFT);
  runOf(finished).status = "failed"; // closed, then the process stopped before the draft was sent
  await finishVisuals(finished as never, runOf(finished) as never, "failed");
  assert.deepEqual(sendState(finished), [null, 1]);

  const turned = autopilot();
  const { env } = fakeEnv();
  const { runId } = await startFor(turned, env, DRAFT);
  runOf(turned).status = "done";
  await turn(turned, runId, env);
  assert.deepEqual(sendState(turned), [null, 1]);
});

test("the worker's sweep closes runs that lost their job and sends their held publish", async () => {
  const db = autopilot();
  await startFor(db, fakeEnv().env, DRAFT);
  assert.equal(await closeStaleRuns(db as never, Date.now()), 0);
  assert.equal(runOf(db).status, "running");
  goQuiet(db);
  assert.equal(await closeStaleRuns(db as never, Date.now()), 1);
  assert.equal(runOf(db).status, "failed");
  assert.deepEqual(sendState(db), [null, 1]);
  const worker = readFileSync(new URL("../src/app/api/worker/route.ts", import.meta.url), "utf8");
  assert.ok(worker.includes("closeStaleRuns("), "the worker sweeps about once an hour");
});
