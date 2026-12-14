import { test } from "node:test";
import assert from "node:assert/strict";
import { runAgentTurn } from "../src/lib/agent/run.ts";
import { MAX_COST_USD, MAX_ERRORS, MAX_TURNS, RENDER_WAIT_MS, RUN_MS, TURN_BUDGET_MS, WAIT_S } from "../src/lib/agent/limits.ts";
import type { AgentDeps, Block, Message, ModelReply, RunRow, Tool, WorkerRow } from "../src/lib/agent/types.ts";

const T0 = Date.parse("2026-12-13T12:00:00Z");
const COST = 0.01;
const TWO_REPLIES = 2;
const GO_ON = { wait: 1 };
const LIMIT_TEXT = "You've reached the limit for this run. Call finish now.";

type Ctx = { state: Record<string, unknown> };
type Resumed = { name: string; input: Record<string, unknown>; rows: WorkerRow[] };

const call = (id: string, name: string, input: Record<string, unknown> = {}): Block => ({ type: "tool_use", id, name, input });
const text = (t: string): Block => ({ type: "text", text: t });
const reply = (...content: Block[]): ModelReply => ({ content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", cost: COST });
const result = (toolUseId: string, content: string): Block => ({ type: "tool_result", tool_use_id: toolUseId, content });
const row = (id: string, status: WorkerRow["status"]): WorkerRow => ({ id, status, public_url: status === "done" ? `https://img/${id}.webp` : null, error: null, meta: {} });
const blocks = (m: Message | undefined): Block[] => (m && typeof m.content !== "string" ? m.content : []);
const resultIds = (m: Message | undefined) => blocks(m).filter((b) => b.type === "tool_result").map((b) => b.tool_use_id);
const userTexts = (messages: Message[]) => messages.filter((m) => m.role === "user" && typeof m.content === "string").map((m) => m.content);

const newRun = (over: Partial<RunRow> = {}): RunRow => ({
  id: "run1",
  status: "running",
  messages: [{ role: "user", content: "p0  intro  140 words  visuals: none" }],
  waiting_on: null,
  waiting_since: null,
  state: { placed: [] },
  turns: 0,
  cost_usd: 0,
  errors: 0,
  created_at: new Date(T0).toISOString(),
  ...over,
});

/** A run kept like the database keeps it (each save is copied in), a scripted model, a clock and a set of tools. */
function harness(script: (ModelReply | Error)[], over: Partial<RunRow> = {}) {
  const h = {
    row: newRun(over),
    clock: T0,
    rows: new Map<string, WorkerRow>(),
    modelCalls: [] as Message[][],
    finished: [] as { why: string; run: RunRow }[],
    saves: [] as Partial<RunRow>[],
    ran: [] as string[],
    resumed: [] as Resumed[],
    finishRefusals: 0, // how many finish calls the tool refuses before it accepts
  };
  const instant = (name: string): Tool<Ctx> => ({
    name,
    description: name,
    input_schema: {},
    run: async (input, ctx) => {
      h.ran.push(name);
      const placed = ctx.state.placed;
      if (name === "place" && Array.isArray(placed)) placed.push(input.part);
      if (name === "finish" && h.finishRefusals > 0) {
        h.finishRefusals -= 1;
        return { content: "finish refused", isError: true };
      }
      return { content: `${name} ok` };
    },
  });
  const screenshot: Tool<Ctx> = {
    name: "screenshot",
    description: "screenshot",
    input_schema: {},
    run: async (input) => {
      h.ran.push("screenshot");
      return { waitFor: [String(input.row)] };
    },
    resume: async (input, rows) => {
      h.resumed.push({ name: "screenshot", input, rows });
      const r = rows[0];
      if (r.status !== "done") return { content: `Failed: ${r.error}`, isError: true };
      return { content: [{ type: "image", source: { type: "url", url: r.public_url } }, text("Page title: Fin")] };
    },
  };
  const tools = [instant("read_part"), screenshot, instant("place"), instant("finish")];
  const deps: AgentDeps<Ctx> = {
    model: async (_system, _tools, messages) => {
      h.modelCalls.push(messages);
      const next = script.shift() ?? new Error("the script ran out");
      if (next instanceof Error) throw next;
      return next;
    },
    rows: async (ids) => ids.flatMap((id) => h.rows.get(id) ?? []),
    save: async (patch) => {
      h.saves.push(patch);
      h.row = { ...h.row, ...structuredClone(patch) };
    },
    finish: async (run, why) => {
      h.finished.push({ why, run });
    },
    now: () => h.clock,
  };
  const turn = () => runAgentTurn(h.row, "system", tools, { state: h.row.state }, deps);
  const setRow = (id: string, status: WorkerRow["status"]) => h.rows.set(id, row(id, status));
  return { h, deps, turn, setRow };
}

test("runs tools and stops when the model calls finish", async () => {
  const { h, turn } = harness([reply(call("u1", "read_part", { part: "p1" })), reply(text("Done."), call("u2", "finish", { summary: "2 shots" }))]);
  assert.deepEqual(await turn(), { done: true });
  assert.deepEqual(h.ran, ["read_part", "finish"]);
  assert.deepEqual(h.finished.map((f) => f.why), ["done"]);
  assert.equal(h.modelCalls.length, TWO_REPLIES);
  assert.deepEqual(h.row.messages.map((m) => m.role), ["user", "assistant", "user", "assistant", "user"]);
  assert.deepEqual(resultIds(h.row.messages.at(-1)), ["u2"]);
  assert.equal(h.row.turns, TWO_REPLIES);
  assert.equal(h.row.cost_usd, COST * TWO_REPLIES);
  // finish gets the run as saved, with the last results in it
  assert.deepEqual(h.finished[0].run.messages, h.row.messages);
});

test("a refused reply ends the run as failed, and nothing in it runs", async () => {
  const refused: ModelReply = { content: [text("I can't help with that."), call("u1", "place", { part: "p1" })], stop_reason: "refusal", cost: COST };
  const { h, turn } = harness([refused]);
  assert.deepEqual(await turn(), { done: true });
  assert.deepEqual(h.finished.map((f) => f.why), ["failed"]);
  assert.deepEqual(h.ran, []);
  assert.equal(h.row.cost_usd, COST, "its cost still counts");
  assert.deepEqual(h.row.messages.map((m) => m.role), ["user"], "a refused reply is not kept in the transcript");
});

test("a reply with no tool calls ends the run as done", async () => {
  const { h, turn } = harness([reply(text("Nothing here needs a visual."))]);
  assert.deepEqual(await turn(), { done: true });
  assert.deepEqual(h.finished.map((f) => f.why), ["done"]);
  assert.deepEqual(h.ran, []);
});

test("a finish the tool refuses doesn't end the run: the model is asked again, and an accepted finish ends it", async () => {
  const { h, turn } = harness([reply(call("u1", "finish", { summary: "a" })), reply(call("u2", "finish", { summary: "b" }))]);
  h.finishRefusals = 1;
  assert.deepEqual(await turn(), { done: true });
  assert.deepEqual(h.ran, ["finish", "finish"]);
  assert.equal(h.modelCalls.length, TWO_REPLIES);
  assert.deepEqual(h.finished.map((f) => f.why), ["done"]);
  assert.deepEqual(resultIds(h.row.messages.at(-1)), ["u2"]);
});
test("a refused finish alone leaves the run going", async () => {
  const { h, turn } = harness([reply(call("u1", "finish", { summary: "a" })), new Error("stop")]);
  h.finishRefusals = 1;
  await turn();
  assert.deepEqual(h.finished, []);
  assert.equal(h.row.status, "running");
});
test("finish runs the other tools of its reply first and saves their results", async () => {
  const { h, turn } = harness([reply(call("u1", "place", { part: "p2" }), call("u2", "finish"))]);
  assert.deepEqual(await turn(), { done: true });
  assert.deepEqual(h.ran, ["place", "finish"]);
  assert.deepEqual(resultIds(h.row.messages.at(-1)), ["u1", "u2"]);
  assert.deepEqual(h.row.state.placed, ["p2"]);
  assert.deepEqual(h.finished.map((f) => f.why), ["done"]);
});

test("a tool that needs the worker pauses the run and resumes with its rows", async () => {
  const { h, turn, setRow } = harness([reply(call("u1", "screenshot", { row: "r1", url: "https://intercom.com" })), reply(call("u2", "finish"))]);

  assert.deepEqual(await turn(), { wait: WAIT_S });
  assert.deepEqual(h.row.waiting_on?.paused.map((p) => p.rowIds), [["r1"]]);
  assert.equal(h.row.waiting_since, new Date(T0).toISOString());
  assert.equal(h.modelCalls.length, 1);

  setRow("r1", "working");
  assert.deepEqual(await turn(), { wait: WAIT_S });
  assert.equal(h.modelCalls.length, 1);
  assert.deepEqual(h.resumed, []);

  setRow("r1", "done");
  assert.deepEqual(await turn(), { done: true });
  assert.deepEqual(h.resumed.map((r) => [r.input.url, r.rows]), [["https://intercom.com", [row("r1", "done")]]]);
  assert.equal(h.row.waiting_on, null);
  assert.equal(h.row.waiting_since, null);
  assert.equal(h.modelCalls.length, TWO_REPLIES);
  const results = h.modelCalls[1].at(-1);
  assert.deepEqual(resultIds(results), ["u1"]);
  assert.deepEqual(blocks(results)[0].content, [{ type: "image", source: { type: "url", url: "https://img/r1.webp" } }, text("Page title: Fin")]);
  assert.deepEqual(h.ran, ["screenshot", "finish"]);
});

test("rows still open after RENDER_WAIT_MS count as failed", async () => {
  const { h, turn, setRow } = harness([reply(call("u1", "screenshot", { row: "r1" })), reply(call("u2", "finish"))]);
  await turn();
  setRow("r1", "working");
  h.clock += RENDER_WAIT_MS;
  assert.deepEqual(await turn(), { done: true });
  assert.deepEqual(h.resumed[0].rows, [{ ...row("r1", "working"), status: "failed", error: "took too long" }]);
  const first = blocks(h.modelCalls[1].at(-1))[0];
  assert.equal(first.is_error, true);
  assert.equal(first.content, "Failed: took too long");
});

test("results of one reply keep the order of its tool_use blocks", async () => {
  const { h, turn, setRow } = harness([reply(call("u1", "read_part"), call("u2", "screenshot", { row: "r1" }), call("u3", "place", { part: "p1" })), reply(call("u4", "finish"))]);
  assert.deepEqual(await turn(), { wait: WAIT_S });
  assert.deepEqual(h.row.waiting_on?.ready.map((b) => b.tool_use_id), ["u1", "u3"]);
  setRow("r1", "done");
  assert.deepEqual(await turn(), { done: true });
  const afterReply = h.row.messages.filter((m) => m.role === "user" && typeof m.content !== "string");
  assert.deepEqual(resultIds(afterReply[0]), ["u1", "u2", "u3"]);
  // the calls that had results while the run waited were not run again
  assert.deepEqual(h.ran, ["read_part", "screenshot", "place", "finish"]);
});

test("on resume a tool call that already has a result is not run again", async () => {
  const messages: Message[] = [
    { role: "user", content: "map" },
    { role: "assistant", content: [call("u1", "read_part", { part: "p1" })] },
    { role: "user", content: [result("u1", "Intercom Fin answers...")] },
  ];
  const { h, turn } = harness([reply(text("No visuals needed."))], { messages });
  assert.deepEqual(await turn(), { done: true });
  assert.deepEqual(h.ran, []);
  assert.deepEqual(h.modelCalls[0], messages);
});

test("a reply saved without its results runs its tools before the next model call", async () => {
  const messages: Message[] = [
    { role: "user", content: "map" },
    { role: "assistant", content: [call("u1", "read_part", { part: "p1" })] },
  ];
  const { h, turn } = harness([reply(call("u2", "finish"))], { messages });
  assert.deepEqual(await turn(), { done: true });
  assert.deepEqual(h.ran, ["read_part", "finish"]);
  assert.deepEqual(resultIds(h.modelCalls[0].at(-1)), ["u1"]);
});

test("a finished reply that was cut off before the run ended finishes without calling the model", async () => {
  const messages: Message[] = [
    { role: "user", content: "map" },
    { role: "assistant", content: [call("u1", "finish")] },
    { role: "user", content: [result("u1", "ok")] },
  ];
  const { h, turn } = harness([], { messages });
  assert.deepEqual(await turn(), { done: true });
  assert.equal(h.modelCalls.length, 0);
  assert.deepEqual(h.ran, []);
  assert.deepEqual(h.finished.map((f) => f.why), ["done"]);
});

test("several tool calls in one reply all run, and the run pauses once", async () => {
  const { h, turn } = harness([reply(call("u1", "screenshot", { row: "r1" }), call("u2", "screenshot", { row: "r2" }))]);
  assert.deepEqual(await turn(), { wait: WAIT_S });
  assert.deepEqual(h.ran, ["screenshot", "screenshot"]);
  assert.deepEqual(h.row.waiting_on?.paused.flatMap((p) => p.rowIds), ["r1", "r2"]);
  assert.equal(h.saves.filter((s) => s.waiting_on).length, 1);
});

test("a finish in a reply that pauses ends the run once the worker is done", async () => {
  const { h, turn, setRow } = harness([reply(call("u1", "screenshot", { row: "r1" }), call("u2", "finish"))]);
  assert.deepEqual(await turn(), { wait: WAIT_S });
  assert.deepEqual(h.finished, []);
  setRow("r1", "done");
  assert.deepEqual(await turn(), { done: true });
  assert.deepEqual(h.finished.map((f) => f.why), ["done"]);
  assert.deepEqual(resultIds(h.row.messages.at(-1)), ["u1", "u2"]);
  assert.equal(h.modelCalls.length, 1);
});

test("tool changes to run.state are saved with their results", async () => {
  const { h, turn } = harness([reply(call("u1", "place", { part: "p3" })), reply(call("u2", "finish"))]);
  await turn();
  const saved = h.saves.find((s) => s.messages && resultIds(s.messages.at(-1)).includes("u1"));
  assert.deepEqual(saved?.state, { placed: ["p3"] });
});

test("a limit warns once, then finishes with limit", async () => {
  const { h, turn, setRow } = harness([reply(call("u1", "screenshot", { row: "r1" }))], { turns: MAX_TURNS });
  assert.deepEqual(await turn(), { wait: WAIT_S });
  assert.deepEqual(userTexts(h.row.messages).slice(1), [LIMIT_TEXT]);
  assert.equal(h.modelCalls[0].at(-1)?.content, LIMIT_TEXT);
  assert.equal(h.row.state.limitWarned, true);
  assert.deepEqual(h.finished, []);

  setRow("r1", "done");
  assert.deepEqual(await turn(), { done: true });
  assert.deepEqual(h.finished.map((f) => f.why), ["limit"]);
  assert.equal(h.modelCalls.length, 1);
  assert.deepEqual(userTexts(h.row.messages).slice(1), [LIMIT_TEXT]);
});

test("cost and time limits warn too", async () => {
  const overCost = harness([reply(call("u1", "finish"))], { cost_usd: MAX_COST_USD });
  await overCost.turn();
  assert.equal(overCost.h.modelCalls[0].at(-1)?.content, LIMIT_TEXT);
  assert.deepEqual(overCost.h.finished.map((f) => f.why), ["done"]);

  const overTime = harness([reply(call("u1", "finish"))], { created_at: new Date(T0 - RUN_MS).toISOString() });
  await overTime.turn();
  assert.equal(overTime.h.modelCalls[0].at(-1)?.content, LIMIT_TEXT);
});

test("three model errors in a row finish the run as failed", async () => {
  const { h, turn } = harness([new Error("overloaded"), new Error("overloaded"), new Error("overloaded")]);
  assert.deepEqual(await turn(), { wait: WAIT_S });
  assert.equal(h.row.errors, 1);
  assert.deepEqual(await turn(), { wait: WAIT_S });
  assert.equal(h.row.errors, MAX_ERRORS - 1);
  assert.deepEqual(await turn(), { done: true });
  assert.equal(h.row.errors, MAX_ERRORS);
  assert.deepEqual(h.finished.map((f) => f.why), ["failed"]);
});

test("a good reply resets the model error count", async () => {
  const { h, turn } = harness([new Error("overloaded"), reply(call("u1", "read_part")), reply(call("u2", "finish"))]);
  await turn();
  assert.equal(h.row.errors, 1);
  assert.deepEqual(await turn(), { done: true });
  assert.equal(h.row.errors, 0);
  assert.deepEqual(h.finished.map((f) => f.why), ["done"]);
});

test("the turn stops at TURN_BUDGET_MS and asks to go on", async () => {
  const { h, deps, turn } = harness([]);
  deps.model = async (_system, _tools, messages) => {
    h.modelCalls.push(messages);
    h.clock += TURN_BUDGET_MS;
    return reply(call(`u${h.modelCalls.length}`, "read_part"));
  };
  assert.deepEqual(await turn(), GO_ON);
  assert.equal(h.modelCalls.length, 1);
  assert.deepEqual(resultIds(h.row.messages.at(-1)), ["u1"]);
  assert.deepEqual(h.finished, []);
});

test("a run that is no longer running does nothing", async () => {
  const { h, turn } = harness([reply(call("u1", "read_part"))], { status: "done" });
  assert.deepEqual(await turn(), { done: true });
  assert.equal(h.modelCalls.length, 0);
  assert.deepEqual(h.finished, []);
});
