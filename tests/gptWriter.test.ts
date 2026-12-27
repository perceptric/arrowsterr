import assert from "node:assert/strict";
import { test } from "node:test";
import { GPT_WRITER, gptBody, gptText, isGpt, pickWriter } from "../src/lib/gptRequest.ts";
import { BRIEF_NOTES_SCHEMA, BRIEF_SCHEMA } from "../src/lib/writerBrief.ts";
import { REWORD_SCHEMA } from "../src/lib/writerSamples.ts";

const CLAUDE = "claude-sonnet-5-5";
const said = (text: string) => [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text }] }];

test("ChatGPT writes when there's an OpenAI key, and WRITER_MODEL can pick another model", () => {
  assert.equal(pickWriter({ OPENAI_API_KEY: "k" }, CLAUDE), GPT_WRITER);
  assert.equal(pickWriter({}, CLAUDE), CLAUDE);
  assert.equal(pickWriter({ OPENAI_API_KEY: "k", WRITER_MODEL: "gpt-6.2-astra" }, CLAUDE), "gpt-6.2-astra");
  assert.equal(pickWriter({ OPENAI_API_KEY: "k", WRITER_MODEL: "claude-opus-5-5" }, CLAUDE), "claude-opus-5-5");
  // A ChatGPT model with no key to call it.
  assert.equal(pickWriter({ WRITER_MODEL: "gpt-6.2-sol" }, CLAUDE), CLAUDE);
  assert.ok(isGpt(GPT_WRITER) && !isGpt(CLAUDE));
});

test("a request puts the brand and samples first, leaves room to think and isn't kept by OpenAI", () => {
  const b = gptBody("Write it.", { prefix: "The samples.", maxTokens: 16_000 }, GPT_WRITER);
  assert.equal(b.input, "The samples.\n\nWrite it.");
  assert.equal(b.max_output_tokens, 32_000);
  assert.equal(b.store, false);
  assert.equal("text" in b, false);
  assert.equal(gptBody("Hi", { maxTokens: 1200 }, GPT_WRITER).max_output_tokens, 8000);
  assert.deepEqual(gptBody("Hi", { maxTokens: 10, schema: REWORD_SCHEMA }, GPT_WRITER).text, { format: { type: "json_schema", name: "reply", strict: true, schema: REWORD_SCHEMA } });
});

test("a cut, refused or empty reply throws, so Claude writes it instead", () => {
  assert.equal(gptText({ status: "completed", output: said("Hello.") }), "Hello.");
  assert.throws(() => gptText({ status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: said("Half an art") }), /incomplete \(max_output_tokens\)/);
  assert.throws(() => gptText({ status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "I can't." }] }] }), /declined: I can't/);
  assert.throws(() => gptText({ status: "completed", output: [{ type: "reasoning" }] }), /no text/);
});

test("the plan's shapes fit OpenAI's strict mode: every field required, nothing extra", () => {
  const check = (s: unknown, at: string) => {
    if (!s || typeof s !== "object") return;
    const o = s as { type?: string; properties?: Record<string, unknown>; required?: string[]; additionalProperties?: boolean; items?: unknown };
    if (o.type === "object") {
      assert.equal(o.additionalProperties, false, at);
      assert.deepEqual([...(o.required ?? [])].sort(), Object.keys(o.properties ?? {}).sort(), at);
      for (const [k, v] of Object.entries(o.properties ?? {})) check(v, `${at}.${k}`);
    }
    check(o.items, `${at}[]`);
  };
  for (const [name, s] of Object.entries({ BRIEF_SCHEMA, BRIEF_NOTES_SCHEMA, REWORD_SCHEMA })) check(s, name);
});
