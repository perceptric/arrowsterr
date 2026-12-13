// The shapes the agent runtime passes around (docs/draft-visuals-design.md, sections 4 and 5). Types only.
// Messages and blocks follow the Anthropic Messages API: an assistant `tool_use` block is { type, id, name, input },
// a user `tool_result` block is { type, tool_use_id, content, is_error? }, and an image result is
// { type: "image", source: { type: "url", url } } inside `content`.

export type Block = Record<string, unknown> & { type: string };
export type Message = { role: "user" | "assistant"; content: string | Block[] };
export type ToolResult = { content: string | Block[]; isError?: boolean };
export type ToolOut = ToolResult | { waitFor: string[] }; // worker row ids
export type WorkerRow = { id: string; status: "queued" | "working" | "done" | "failed"; public_url: string | null; error: string | null; meta: Record<string, unknown> };
export type Tool<C> = {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  run: (input: Record<string, unknown>, ctx: C) => Promise<ToolOut>;
  // Called in a later job, once the rows from waitFor are settled. Closures don't survive between jobs, so the input is passed again.
  resume?: (input: Record<string, unknown>, rows: WorkerRow[], ctx: C) => Promise<ToolResult>;
};
export type Paused = { toolUseId: string; tool: string; input: Record<string, unknown>; rowIds: string[] };
// ready holds the tool_result blocks of the same reply that didn't pause; they go in the same user message.
export type Waiting = { paused: Paused[]; ready: Block[] };
/**
 * One run in `agent_runs`. Tools keep their working data in `state` and change it in place, so the ctx a job builds
 * must hold this same object: the runtime saves `state` together with each batch of tool results.
 */
export type RunRow = { id: string; status: "running" | "done" | "failed"; messages: Message[]; waiting_on: Waiting | null; waiting_since: string | null; state: Record<string, unknown>; turns: number; cost_usd: number; errors: number; created_at: string };
export type ModelReply = { content: Block[]; stop_reason: string; cost: number };
export type AgentDeps<C> = {
  model: (system: string, tools: Tool<C>[], messages: Message[]) => Promise<ModelReply>;
  rows: (ids: string[]) => Promise<WorkerRow[]>;
  save: (patch: Partial<RunRow>) => Promise<void>;
  finish: (run: RunRow, why: "done" | "limit" | "failed") => Promise<void>;
  now: () => number;
};
/** `wait` is seconds until the next job-turn. */
export type TurnOut = { wait: number } | { done: true };
