// ChatGPT writes and Claude stands in, with both APIs answered here instead of over the network.
import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, test } from "node:test";

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { proseModel, writeJson, writerModel, writeText } = await import("../src/lib/writerModel.ts");
const { metered, meterTotal } = await import("../src/lib/meter.ts");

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

test("ChatGPT writes, its cost is counted, and the writer's other calls stay on Claude", async () => {
  openai = () => gpt("Hello.");
  const cost = await metered(null, "t", async () => {
    assert.deepEqual(await writeText("Write.", { prefix: "Samples.", maxTokens: 100 }), { text: "Hello.", cut: false });
    return meterTotal();
  });
  assert.deepEqual(calls.map((c) => [c.host, c.body.model]), [["api.openai.com", "gpt-6.2-sol"]]);
  assert.equal(Math.round(cost * 1e6), 600 * 2 + 40 + 1000); // 600 new tokens in, 400 cached, 100 out
  assert.equal(writerModel(), "claude-sonnet-5-5");
});

test("Claude writes it when OpenAI refuses the call, cuts the reply or sends broken JSON", async () => {
  for (const answer of [() => json({ error: { message: "bad key" } }, 401), () => gpt('{"by":"ChatG', "incomplete"), () => gpt("no JSON here")]) {
    calls.length = 0;
    openai = answer;
    assert.deepEqual(await writeJson("Plan.", { type: "object" }, { maxTokens: 100 }), { by: "Claude" });
    assert.deepEqual(calls.map((c) => c.host), ["api.openai.com", "api.anthropic.com"]);
  }
});

test("with no OpenAI key, only Claude is called", async () => {
  delete process.env.OPENAI_API_KEY;
  assert.equal(proseModel(), "claude-sonnet-5-5");
  assert.equal((await writeText("Write.", { maxTokens: 100 })).text, '{"by":"Claude"}');
  assert.deepEqual(calls.map((c) => c.host), ["api.anthropic.com"]);
});
