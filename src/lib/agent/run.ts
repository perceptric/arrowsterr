// One job-turn of an agent run (docs/draft-visuals-design.md, section 5): ask Claude with the saved transcript, run
// the tools it calls, save their results, and pause while the worker makes images. A job that dies is picked up again
// from the saved transcript, and a tool call that already has a result never runs twice.
// Pure: the model, the worker rows and the saves come in as deps, so tests run it offline.
import { MAX_COST_USD, MAX_ERRORS, MAX_TURNS, RENDER_WAIT_MS, RUN_MS, TURN_BUDGET_MS, WAIT_S } from "./limits.ts";
import type { AgentDeps, Block, Message, ModelReply, Paused, RunRow, Tool, ToolOut, ToolResult, TurnOut, Waiting, WorkerRow } from "./types.ts";

const FINISH_TOOL = "finish";
const GO_ON_S = 1; // the next job-turn carries on at once
const LIMIT_TEXT = "You've reached the limit for this run. Call finish now.";
const TOO_LONG = "took too long";
const REFUSAL = "refusal"; // the model's stop_reason when it declines to go on

type ToolUse = { id: string; name: string; input: Record<string, unknown> };
type Turn<C> = { live: RunRow; system: string; tools: Tool<C>[]; ctx: C; deps: AgentDeps<C>; started: number };
type EndReason = Parameters<AgentDeps<unknown>["finish"]>[1];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isOpen = (r: WorkerRow) => r.status === "queued" || r.status === "working";
const failure = (text: string): ToolResult => ({ content: text, isError: true });
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The tool calls of an assistant message, in order. */
function toolUses(m: Message | undefined): ToolUse[] {
  if (m?.role !== "assistant" || typeof m.content === "string") return [];
  return m.content
    .filter((b) => b.type === "tool_use")
    .map((b) => ({ id: String(b.id), name: String(b.name), input: isRecord(b.input) ? b.input : {} }));
}

const lastReply = (messages: Message[]) => [...messages].reverse().find((m) => m.role === "assistant");
/** True when the reply called finish and the latest results show that call was accepted (a refused finish has is_error). */
function finishAccepted(messages: Message[]): boolean {
  const finishIds = toolUses(lastReply(messages)).filter((u) => u.name === FINISH_TOOL).map((u) => u.id);
  const results = messages.at(-1);
  if (!finishIds.length || results?.role !== "user" || typeof results.content === "string") return false;
  const refused = results.content.some((b) => b.type === "tool_result" && finishIds.includes(String(b.tool_use_id)) && b.is_error === true);
  return !refused;
}

const resultBlock = (toolUseId: string, r: ToolResult): Block => ({
  type: "tool_result",
  tool_use_id: toolUseId,
  content: r.content,
  ...(r.isError ? { is_error: true } : {}),
});

/** Maps items one at a time, in order: tools share the run's state, so they never run side by side. */
const inOrder = <T, R>(items: T[], f: (item: T) => Promise<R>): Promise<R[]> =>
  items.reduce<Promise<R[]>>(async (done, item) => [...(await done), await f(item)], Promise.resolve([]));

const limitHit = (run: RunRow, now: number) =>
  run.turns >= MAX_TURNS || run.cost_usd >= MAX_COST_USD || now - Date.parse(run.created_at) >= RUN_MS;

/** Saves a patch and keeps the in-memory row in step, so later saves in this turn build on what is saved. */
async function save<C>(t: Turn<C>, patch: Partial<RunRow>) {
  await t.deps.save(patch);
  Object.assign(t.live, patch);
}

async function end<C>(t: Turn<C>, why: EndReason): Promise<TurnOut> {
  await t.deps.finish(t.live, why);
  return { done: true };
}

async function runTool<C>(t: Turn<C>, use: ToolUse): Promise<ToolOut> {
  const tool = t.tools.find((x) => x.name === use.name);
  if (!tool) return failure(`There is no tool called ${use.name}.`);
  try {
    return await tool.run(use.input, t.ctx);
  } catch (e) {
    return failure(`Failed: ${messageOf(e)}`);
  }
}

async function resumeTool<C>(t: Turn<C>, p: Paused, rows: WorkerRow[]): Promise<ToolResult> {
  const tool = t.tools.find((x) => x.name === p.tool);
  if (!tool?.resume) return failure(`${p.tool} can't pick up its work.`);
  try {
    return await tool.resume(p.input, rows, t.ctx);
  } catch (e) {
    return failure(`Failed: ${messageOf(e)}`);
  }
}

/** Runs every call of a reply in order, then saves the results, or the paused calls if any of them need the worker. */
async function runReply<C>(t: Turn<C>, uses: ToolUse[]): Promise<"paused" | "saved"> {
  const outs = await inOrder(uses, async (use) => ({ use, out: await runTool(t, use) }));
  const paused: Paused[] = outs.flatMap(({ use, out }) => ("waitFor" in out ? [{ toolUseId: use.id, tool: use.name, input: use.input, rowIds: out.waitFor }] : []));
  const ready = outs.flatMap(({ use, out }) => ("waitFor" in out ? [] : [resultBlock(use.id, out)]));
  if (paused.length) {
    await save(t, { waiting_on: { paused, ready }, waiting_since: new Date(t.deps.now()).toISOString(), state: t.live.state });
    return "paused";
  }
  await save(t, { messages: [...t.live.messages, { role: "user", content: ready }], state: t.live.state });
  return "saved";
}

/**
 * Gives each paused call its result from tool.resume once its rows are settled, or once RENDER_WAIT_MS has passed
 * (rows still open then count as failed). Every result of the reply goes in one user message, in the order of its
 * tool calls. False while still waiting.
 */
async function resumePaused<C>(t: Turn<C>, waiting: Waiting): Promise<boolean> {
  const ids = waiting.paused.flatMap((p) => p.rowIds);
  const found = new Map((await t.deps.rows(ids)).map((r) => [r.id, r]));
  // A row that can't be found counts as open, so it ends as "took too long" like a stuck one.
  const rowOf = (id: string): WorkerRow => found.get(id) ?? { id, status: "queued", public_url: null, error: null, meta: {} };
  const waited = t.live.waiting_since ? t.deps.now() - Date.parse(t.live.waiting_since) : RENDER_WAIT_MS;
  if (waited < RENDER_WAIT_MS && ids.map(rowOf).some(isOpen)) return false;

  const settled = (r: WorkerRow): WorkerRow => (isOpen(r) ? { ...r, status: "failed", error: TOO_LONG } : r);
  const resumed = await inOrder(waiting.paused, async (p) => resultBlock(p.toolUseId, await resumeTool(t, p, p.rowIds.map(rowOf).map(settled))));
  const order = toolUses(lastReply(t.live.messages)).map((u) => u.id);
  const at = (b: Block) => order.indexOf(String(b.tool_use_id));
  const results = [...waiting.ready, ...resumed].sort((a, b) => at(a) - at(b));
  await save(t, { messages: [...t.live.messages, { role: "user", content: results }], waiting_on: null, waiting_since: null, state: t.live.state });
  return true;
}

/**
 * Brings the transcript up to date with the latest reply: resumes paused calls, runs calls that have no result yet
 * (a job died after saving the reply), and ends the run when that reply called finish or no tools at all.
 * Null means the model is asked next.
 */
async function answerReply<C>(t: Turn<C>): Promise<TurnOut | null> {
  if (t.live.waiting_on && !(await resumePaused(t, t.live.waiting_on))) return { wait: WAIT_S };
  const last = t.live.messages.at(-1);
  if (last?.role === "assistant") {
    const uses = toolUses(last);
    if (!uses.length) return end(t, "done");
    if ((await runReply(t, uses)) === "paused") return { wait: WAIT_S };
  }
  return finishAccepted(t.live.messages) ? end(t, "done") : null;
}

async function ask<C>(t: Turn<C>): Promise<ModelReply | null> {
  try {
    return await t.deps.model(t.system, t.tools, t.live.messages);
  } catch {
    return null;
  }
}

/**
 * One model call and its tools. At a limit Claude is told once to call finish; the next time, the run ends.
 * MAX_ERRORS model errors in a row end the run as failed. Null means go on.
 */
async function step<C>(t: Turn<C>): Promise<TurnOut | null> {
  if (limitHit(t.live, t.deps.now())) {
    if (t.live.state.limitWarned === true) return end(t, "limit");
    // In place: the tools' ctx holds this same state object.
    Object.assign(t.live.state, { limitWarned: true });
    await save(t, { messages: [...t.live.messages, { role: "user", content: LIMIT_TEXT }], state: t.live.state });
  }
  const reply = await ask(t);
  if (!reply) {
    const errors = t.live.errors + 1;
    await save(t, { errors });
    return errors >= MAX_ERRORS ? end(t, "failed") : { wait: WAIT_S };
  }
  if (reply.stop_reason === REFUSAL) {
    // Nothing in a refused reply runs, and it isn't kept: a job that dies here asks again rather than ending as done.
    await save(t, { turns: t.live.turns + 1, cost_usd: t.live.cost_usd + reply.cost });
    return end(t, "failed");
  }
  await save(t, {
    messages: [...t.live.messages, { role: "assistant", content: reply.content }],
    turns: t.live.turns + 1,
    cost_usd: t.live.cost_usd + reply.cost,
    errors: 0,
  });
  return answerReply(t);
}

/** Asks the model until the run pauses or ends, or this job-turn has used TURN_BUDGET_MS. */
async function steps<C>(t: Turn<C>): Promise<TurnOut> {
  if (t.deps.now() - t.started >= TURN_BUDGET_MS) return { wait: GO_ON_S };
  return (await step(t)) ?? steps(t);
}

/** Runs one job-turn of an agent run. `wait` is seconds until the next job-turn; `done` means the run has ended. */
export async function runAgentTurn<C>(run: RunRow, system: string, tools: Tool<C>[], ctx: C, deps: AgentDeps<C>): Promise<TurnOut> {
  if (run.status !== "running") return { done: true };
  const t: Turn<C> = { live: { ...run }, system, tools, ctx, deps, started: deps.now() };
  return (await answerReply(t)) ?? steps(t);
}
