import "server-only";
import OpenAI from "openai";
import { askClaude, askJson, claudeModel, parseJson } from "./claude";
import { gptBody, gptText, isGpt, pickWriter, type WriteOpts } from "./gptRequest";
import { charge, gptCost } from "./meter";

// Who writes the articles: ChatGPT, with Claude standing in when there's no OpenAI key or OpenAI can't answer.
// The plan and everything a reader sees go through here. The fact check, modules, images and Zippie stay on Claude.

const GPT_MS = 150_000; // leaves room for Claude to stand in, inside the worker route's 300 seconds

/** The model that writes the prose. */
export const proseModel = () => pickWriter(process.env, claudeModel());
/** The Claude model for the writer's other calls, and for the prose when ChatGPT can't. */
export const writerModel = () => (isGpt(proseModel()) ? claudeModel() : proseModel());

async function askGpt(prompt: string, opts: WriteOpts, model: string): Promise<string> {
  const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  const r = await client.responses.create(gptBody(prompt, opts, model), { signal: AbortSignal.timeout(GPT_MS) });
  const u = r.usage;
  if (u) charge("openai", gptCost(model, u.input_tokens, u.input_tokens_details?.cached_tokens ?? 0, u.output_tokens));
  return gptText(r);
}

/** ChatGPT's answer, or null when Claude should write it: Claude is the writer, or ChatGPT couldn't. */
async function fromGpt<T>(prompt: string, opts: WriteOpts, read: (text: string) => T): Promise<T | null> {
  const model = proseModel();
  if (!isGpt(model)) return null;
  try {
    return read(await askGpt(prompt, opts, model));
  } catch (e) {
    console.error(`${model} couldn't write this, so Claude does:`, e instanceof Error ? e.message : e);
    return null;
  }
}

/** Prose as Markdown or plain text. `cut` is true when it ran out of room before it ended. */
export async function writeText(prompt: string, opts: Omit<WriteOpts, "schema">): Promise<{ text: string; cut: boolean }> {
  const text = await fromGpt(prompt, opts, (t) => t);
  return text === null ? askClaude(prompt, { ...opts, model: writerModel() }) : { text, cut: false };
}

/** Prose in a fixed JSON shape: the plan, reworded lines, a page's edits. */
export async function writeJson<T>(prompt: string, schema: Record<string, unknown>, opts: Omit<WriteOpts, "schema">): Promise<T> {
  return ((await fromGpt(prompt, { ...opts, schema }, parseJson)) as T | null) ?? askJson<T>(prompt, schema, { ...opts, model: writerModel() });
}
