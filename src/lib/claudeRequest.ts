// The one place a Claude request is put together, and its reply read (used by claude.ts and the writer baseline).
// Pure, so tests cover it with no network.
//
// JSON replies turn thinking off. Sonnet 5.5 can think on its own, and on a long brief it can spend the whole
// max_tokens thinking and return no text at all (seen on the Phase 0 baseline run, November 2026). A JSON reply needs
// its tokens for the answer. Models name "off" differently: Sonnet 5.5 wants "between_tools" and refuses "disabled",
// with an error that names the right one. Haiku 5.5 takes "disabled" and refuses "between_tools". Opus 5.5 and Fable
// refuse both, so they get no thinking field. thinkingOffFor picks the start, thinkingFix reads a refusal, and claude.ts
// remembers the answer per model.

import { FILES_BLOCK, type Picture } from "./chatFiles.ts";
import { FOLLOWUPS_BLOCK } from "./followups.ts";

/** "omit" sends no thinking field at all. */
export type ThinkingOff = "between_tools" | "disabled" | "omit";

/** How a model takes "thinking off", as far as we know before asking. */
export function thinkingOffFor(model: string): ThinkingOff {
  if (/sonnet-5-5/.test(model)) return "between_tools";
  if (/opus-5-5|fable|mythos/.test(model)) return "omit";
  return "disabled";
}

export type AskOpts = {
  searches?: number;
  maxTokens?: number;
  model?: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  schema?: Record<string, unknown>;
  prefix?: string;
  system?: string;
  /** A PDF in base64, sent before the prompt. */
  pdf?: string;
  /** A picture, sent before the prompt. */
  picture?: Picture;
  /** Stops the call, its retries too. */
  signal?: AbortSignal;
};

export const SEARCH_TOOL = "web_search_20260209" as const;

type Text = { type: "text"; text: string; cache_control?: { type: "ephemeral" } };
type Image = { type: "image"; source: Picture & { type: "base64" } };
type Pdf = { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string } };

/** The request body for messages.create, before any pause_turn messages are added. */
export function requestBody(prompt: string, opts: AskOpts, model: string, off: ThinkingOff = thinkingOffFor(model)) {
  const before: (Text | Pdf | Image)[] = [
    ...(opts.prefix ? [{ type: "text" as const, text: opts.prefix, cache_control: { type: "ephemeral" as const } }] : []),
    ...(opts.pdf ? [{ type: "document" as const, source: { type: "base64" as const, media_type: "application/pdf" as const, data: opts.pdf } }] : []),
    ...(opts.picture ? [{ type: "image" as const, source: { type: "base64" as const, ...opts.picture } }] : []),
  ];
  const content: string | (Text | Pdf | Image)[] = before.length ? [...before, { type: "text", text: prompt }] : prompt;
  return {
    model,
    max_tokens: opts.maxTokens ?? 16000,
    ...(opts.system ? { system: [{ type: "text" as const, text: opts.system, cache_control: { type: "ephemeral" as const } }] } : {}),
    messages: [{ role: "user" as const, content }],
    // With a schema, the API makes sure the reply is valid JSON in that shape.
    ...(opts.effort || opts.schema
      ? { output_config: { ...(opts.effort ? { effort: opts.effort } : {}), ...(opts.schema ? { format: { type: "json_schema" as const, schema: opts.schema } } : {}) } }
      : {}),
    ...(opts.schema && off !== "omit" ? { thinking: { type: off } } : {}),
    ...(opts.searches ? { tools: [{ type: SEARCH_TOOL, name: "web_search" as const, max_uses: opts.searches }] } : {}),
  };
}

type Block = { type: string; text?: string };

/**
 * The text of a finished reply. A reply that ran out of tokens before writing any text throws a clear error, so the
 * job retries it, rather than failing later on an empty JSON parse.
 */
export function replyText(msg: { content: Block[]; stop_reason: string | null; usage?: { output_tokens?: number } }): string {
  const text = msg.content.filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  if (!text.trim() && msg.stop_reason === "max_tokens") {
    throw new Error(`Claude used all ${msg.usage?.output_tokens ?? "its"} reply tokens before writing an answer (${msg.content.map((b) => b.type).join(", ") || "nothing"}).`);
  }
  return text;
}

/**
 * When the API refuses how thinking was turned off, the type to try next: the one the error names, or else the next
 * one down ("between_tools", then "disabled", then no thinking field). Otherwise null.
 */
export function thinkingFix(message: string, tried: ThinkingOff): ThinkingOff | null {
  if (!/thinking/i.test(message) || tried === "omit") return null;
  const named = /send\s+\\?"thinking\\?"\s*:\s*\{\s*\\?"type\\?"\s*:\s*\\?"(between_tools|disabled)\\?"/i.exec(message)?.[1] as ThinkingOff | undefined;
  if (named) return named !== tried ? named : null;
  // e.g. "thinking.type.between_tools" is not supported for this model.
  if (new RegExp(`thinking\\.type\\.${tried}\\\\?"? is not supported`, "i").test(message)) return tried === "between_tools" ? "disabled" : "omit";
  return null;
}

/**
 * Earlier turns of a saved chat, ready to send again: thinking blocks come out. Each one is tied to the system prompt
 * it was made under, and Zippie's prompt changes from message to message (the page, a picked skill), so the API
 * refuses an old one ("bound to a different conversation"). Claude doesn't need them once a turn is over.
 */
export function withoutThinking<T extends { role: string; content: unknown }>(turns: T[]): T[] {
  return turns.map((t) => {
    if (t.role !== "assistant" || !Array.isArray(t.content)) return t;
    const blocks = t.content as { type: string }[];
    const kept = blocks.filter((b) => b.type !== "thinking" && b.type !== "redacted_thinking");
    if (kept.length === blocks.length) return t;
    return { ...t, content: kept.length ? kept : [{ type: "text", text: "(no reply)" }] };
  });
}

type SavedBlock = { type: string; text?: string; id?: string; tool_use_id?: string; [k: string]: unknown };
type Turn = { role: "user" | "assistant"; content: string | SavedBlock[] };
const STOPPED = "This step stopped before it finished.";

/**
 * A saved chat made safe to send again. A turn that stopped halfway (a timeout, a crash, a closed tab) can leave a
 * tool call with no result, an empty reply or two turns from the same side in a row, and Claude refuses the whole
 * chat for any of those. This drops thinking and empty blocks, gives every tool call a result, drops results with no
 * call, joins turns from the same side, and starts the chat on the person's turn.
 */
export function cleanHistory<T extends { role: string; content: unknown }>(turns: T[]): Turn[] {
  const blocksOf = (c: unknown): SavedBlock[] => (typeof c === "string" ? (c.trim() ? [{ type: "text", text: c }] : []) : Array.isArray(c) ? (c as SavedBlock[]) : []);
  const keep = (b: SavedBlock) => b && typeof b.type === "string" && b.type !== "thinking" && b.type !== "redacted_thinking" && b.type !== FOLLOWUPS_BLOCK && b.type !== FILES_BLOCK && !(b.type === "text" && !String(b.text ?? "").trim());
  // Join turns from the same side, without empty blocks.
  const joined: { role: "user" | "assistant"; blocks: SavedBlock[] }[] = [];
  for (const t of turns) {
    if (t.role !== "user" && t.role !== "assistant") continue;
    const blocks = blocksOf(t.content).filter(keep);
    if (!blocks.length) continue;
    const last = joined[joined.length - 1];
    if (last && last.role === t.role) last.blocks.push(...blocks);
    else joined.push({ role: t.role, blocks });
  }
  while (joined.length && joined[0].role !== "user") joined.shift();
  // Every tool call gets its result in the next turn, results first; results with no call go.
  const out: { role: "user" | "assistant"; blocks: SavedBlock[] }[] = [];
  for (let i = 0; i < joined.length; i++) {
    const t = joined[i];
    if (t.role === "assistant") {
      out.push(t);
      const ids = t.blocks.filter((b) => b.type === "tool_use").map((b) => String(b.id));
      if (!ids.length) continue;
      const next = joined[i + 1]?.role === "user" ? joined[++i] : { role: "user" as const, blocks: [] };
      const results = next.blocks.filter((b) => b.type === "tool_result" && ids.includes(String(b.tool_use_id)));
      const have = new Set(results.map((b) => String(b.tool_use_id)));
      const missing = ids.filter((id) => !have.has(id)).map((id): SavedBlock => ({ type: "tool_result", tool_use_id: id, content: STOPPED, is_error: true }));
      out.push({ role: "user", blocks: [...results, ...missing, ...next.blocks.filter((b) => b.type !== "tool_result")] });
      continue;
    }
    const blocks = t.blocks.filter((b) => b.type !== "tool_result");
    if (!blocks.length) continue;
    const last = out[out.length - 1];
    if (last?.role === "user") last.blocks.push(...blocks);
    else out.push({ role: "user", blocks });
  }
  return out.map((t) => ({ role: t.role, content: t.role === "user" && t.blocks.length === 1 && t.blocks[0].type === "text" ? String(t.blocks[0].text) : t.blocks }));
}

/**
 * What a chat agent does after one of Claude's turns:
 *   tools     run the tools it called
 *   continue  its reply hit max_tokens: ask it to go on from where it stopped
 *   nudge     it ended with no words for the person yet (thinking used the turn): ask it to answer now, once
 *   done      the reply is finished
 */
export function afterTurn(stop: string | null, wroteText: boolean, nudged: boolean, continued: number): "tools" | "continue" | "nudge" | "done" {
  if (stop === "tool_use") return "tools";
  if (stop === "max_tokens" && continued < 2) return "continue";
  if (!wroteText && !nudged) return "nudge";
  return "done";
}

/** A reply cut at max_tokens can end in a tool call with half its input; send back only the finished blocks. */
export function cutReply<T extends { type: string }>(content: T[]): T[] {
  return content.filter((b) => b.type !== "tool_use" && b.type !== "server_tool_use");
}

/** Resolve with `late()` when `work` takes longer than `ms`. The work itself keeps running. */
export function withDeadline<T>(work: Promise<T>, ms: number, late: () => T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(late()), Math.max(0, ms));
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/** A reply that came back but holds no JSON we can read. Its message is for a person; `cause` has the parser's own words. */
export class UnreadableReply extends Error {
  constructor(cause: unknown) {
    super("Zippie's answer came back scrambled. Try again.", { cause });
    this.name = "UnreadableReply";
  }
}

/**
 * For a step that only improves a draft: its reply, or null when the reply can't be read, so the draft goes on without
 * it. Any other error, like a busy API, still stops the turn, and the job runs the step again.
 */
export async function orSkip(reply: Promise<unknown>): Promise<unknown> {
  try {
    return await reply;
  } catch (e) {
    if (!(e instanceof UnreadableReply)) throw e;
    console.error("Skipped a step with an unreadable reply:", e.cause);
    return null;
  }
}
