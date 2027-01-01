// ChatGPT writes and Claude stands in, with both APIs answered here instead of over the network.
import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, test } from "node:test";

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { proseModel, writeJson, writeText } = await import("../src/lib/writerModel.ts");
const { claudeCost, metered, meterTotal } = await import("../src/lib/meter.ts");
const { askJson } = await import("../src/lib/claude.ts");

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const calls: { host: string; body: Record<string, unknown> }[] = [];
let openai: () => Response;
const gpt = (text: string, status = "completed") => json({ id: "r", object: "response", status, output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text, annotations: [] }] }], usage: { input_tokens: 1000, input_tokens_details: { cached_tokens: 400 }, output_tokens: 100, total_tokens: 1100 } });

globalThis.fetch = (async (url: unknown, init?: { body?: unknown }) => {
  const host = new URL(url instanceof Request ? url.url : String(url)).host;
  calls.push({ host, body: JSON.parse(String(init?.body ?? "{}")) });
  if (host === "api.openai.com") return openai();
  return json({ id: "m", type: "message", role: "assistant", model: "claude", stop_reason: "end_turn", content: [{ type: "text", text: '{"by":"Claude"}' }], usage: { input_tokens: 1, output_tokens: 1 } });
}) as typeof fetch;

beforeEach(() => {
  calls.length = 0;
  for (const k of ["WRITER_MODEL", "CLAUDE_MODEL"]) delete process.env[k];
  Object.assign(process.env, { OPENAI_API_KEY: "test", ANTHROPIC_API_KEY: "test" });
});

test("ChatGPT writes and its cost is counted", async () => {
  openai = () => gpt("Hello.");
  const cost = await metered(null, "t", async () => {
    assert.deepEqual(await writeText("Write.", { prefix: "Samples.", maxTokens: 100 }), { text: "Hello.", cut: false });
    return meterTotal();
  });
  assert.deepEqual(calls.map((c) => [c.host, c.body.model]), [["api.openai.com", "gpt-6.2-sol"]]);
  assert.equal(Math.round(cost * 1e6), 600 * 2 + 40 + 1000); // 600 new tokens in, 400 cached, 100 out
});

test("Claude writes it when OpenAI refuses the call, cuts the reply or sends broken JSON", async () => {
  for (const answer of [() => json({ error: { message: "bad key" } }, 401), () => gpt('{"by":"ChatG', "incomplete"), () => gpt("no JSON here")]) {
    calls.length = 0;
    openai = answer;
    assert.deepEqual(await writeJson("Plan.", { type: "object" }, { maxTokens: 100 }), { by: "Claude" });
    assert.deepEqual(calls.map((c) => c.body.model), ["gpt-6.2-sol", "claude-sonnet-5-5"]);
  }
});

test("with no OpenAI key, only Claude is called", async () => {
  delete process.env.OPENAI_API_KEY;
  assert.equal(proseModel(), "claude-sonnet-5-5");
  assert.equal((await writeText("Write.", { maxTokens: 100 })).text, '{"by":"Claude"}');
  assert.deepEqual(calls.map((c) => c.host), ["api.anthropic.com"]);
});

test("everything but prose uses Haiku, unless CLAUDE_MODEL names another", async () => {
  await askJson("Notes.", { type: "object" });
  process.env.CLAUDE_MODEL = "claude-sonnet-5-5";
  await askJson("Notes.", { type: "object" });
  assert.deepEqual(calls.map((c) => c.body.model), ["claude-haiku-5-5", "claude-sonnet-5-5"]);
});

test("a Claude reply's cost counts its cached tokens, and Haiku costs 5 times as much past 100,000 tokens", () => {
  const usd = (model: string, input_tokens: number, read: number, write: number) => Math.round(claudeCost(model, { input_tokens, output_tokens: 1000, cache_read_input_tokens: read, cache_creation_input_tokens: write, server_tool_use: { web_search_requests: 1 } }) * 1e6);
  assert.equal(usd("claude-haiku-5-5", 10_000, 50_000, 40_000), 10_000 + 1000 + 500 + 5000 + 500);
  assert.equal(usd("claude-haiku-5-5", 10_001, 50_000, 40_000), 10_000 + Math.round((10_001 + 5000 + 50_000) * 0.5 + 2500));
  assert.equal(usd("claude-sonnet-5-5", 10_000, 50_000, 400_000), 10_000 + (10_000 + 5000 + 500_000) * 2 + 10_000);
});
