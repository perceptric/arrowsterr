// The one place a ChatGPT request for writing is put together, and its reply read (used by writerModel.ts).
// Pure, so tests cover it with no network.
import type OpenAI from "openai";

export type WriteOpts = {
  /** The long, stable start shared by a draft's calls. OpenAI caches a repeated start on its own. */
  prefix?: string;
  maxTokens: number;
  schema?: Record<string, unknown>;
};

/** The model that writes articles, unless WRITER_MODEL names another. It costs what Claude Sonnet 5.5 does. */
export const GPT_WRITER = "gpt-6.2-sol";
export const isGpt = (model: string) => /^gpt-/i.test(model);

/** Which model writes: WRITER_MODEL when it's set, else ChatGPT when there's an OpenAI key, else Claude. */
export function pickWriter(env: Record<string, string | undefined>, claude: string): string {
  const named = env.WRITER_MODEL?.trim();
  if (named && (!isGpt(named) || env.OPENAI_API_KEY?.trim())) return named;
  return env.OPENAI_API_KEY?.trim() ? GPT_WRITER : claude;
}

/** The request body for responses.create. max_output_tokens also pays for thinking, so it gets twice the room. */
export function gptBody(prompt: string, opts: WriteOpts, model: string): OpenAI.Responses.ResponseCreateParamsNonStreaming {
  return {
    model,
    input: opts.prefix ? `${opts.prefix}\n\n${prompt}` : prompt,
    max_output_tokens: Math.max(opts.maxTokens * 2, 8000),
    // OpenAI keeps replies for 30 days unless told not to. These hold a customer's brand and drafts.
    store: false,
    ...(opts.schema ? { text: { format: { type: "json_schema" as const, name: "reply", strict: true, schema: opts.schema } } } : {}),
  };
}

type Reply = { status?: string; incomplete_details?: { reason?: string } | null; output: { type: string; content?: unknown }[] };

/** The text of a finished reply. One that was cut, refused or came back empty throws, so Claude writes it instead. */
export function gptText(r: Reply): string {
  const parts = r.output.flatMap((o) => (o.type === "message" && Array.isArray(o.content) ? (o.content as { type: string; text?: string; refusal?: string }[]) : []));
  const refusal = parts.find((p) => p.type === "refusal");
  if (refusal) throw new Error(`ChatGPT declined: ${refusal.refusal ?? "no reason given"}`);
  if (r.status && r.status !== "completed") throw new Error(`ChatGPT's reply is ${r.status} (${r.incomplete_details?.reason ?? "no reason given"}).`);
  const text = parts.map((p) => (p.type === "output_text" ? (p.text ?? "") : "")).join("");
  if (!text.trim()) throw new Error("ChatGPT sent back no text.");
  return text;
}
