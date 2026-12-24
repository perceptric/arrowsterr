import { test } from "node:test";
import assert from "node:assert/strict";
import { orSkip, UnreadableReply } from "../src/lib/claudeRequest.ts";
import { isGrammarError, parseJson, schemaPrompt } from "../src/lib/jsonReply.ts";

test("spots the API's grammar too large error", () => {
  const msg = '400 {"type":"error","error":{"type":"invalid_request_error","message":"The compiled grammar is too large, which would cause performance issues. Simplify your tool schemas or reduce the number of strict tools."}}';
  assert.equal(isGrammarError(Object.assign(new Error(msg), { status: 400 })), true);
  assert.equal(isGrammarError(new Error(msg)), true);
});

test("leaves other errors alone", () => {
  assert.equal(isGrammarError(Object.assign(new Error("429 rate limited"), { status: 429 })), false);
  assert.equal(isGrammarError(Object.assign(new Error("400 max_tokens is too large"), { status: 400 })), false);
  assert.equal(isGrammarError(Object.assign(new Error("compiled grammar is too large"), { status: 500 })), false);
  assert.equal(isGrammarError(null), false);
});

test("writes the schema into the prompt", () => {
  const p = schemaPrompt("Build the kit.", { type: "object", required: ["name"] });
  assert.ok(p.startsWith("Build the kit."));
  assert.ok(p.includes('{"type":"object","required":["name"]}'));
});

test("an answer given twice in a row is read, and the fuller one wins", () => {
  // What stopped a draft in December 2026: Unexpected character "{" at position 25.
  assert.deepEqual(parseJson('{"edits": [], "cut": []} {"edits": [{"id": "1.0.0"}], "cut": []}'), { edits: [{ id: "1.0.0" }], cut: [] });
  assert.deepEqual(parseJson('{"edits":[{"id":"1.0.0"}],"cut":[]}{"edits":[],"cut":[]}'), { edits: [{ id: "1.0.0" }], cut: [] });
  assert.deepEqual(parseJson('{"edits":[]}\n{"edits":[{"id":"a"}]}'), { edits: [{ id: "a" }] });
});

test("words, fences and braces around or inside the answer don't confuse it", () => {
  assert.deepEqual(parseJson('Here it is:\n```json\n{"text":"use {name} or \\"}\\" here"}\n```\nI kept {name}.'), { text: 'use {name} or "}" here' });
  assert.deepEqual(parseJson('{"a":1}'), { a: 1 });
});

test("small mistakes are still fixed", () => {
  assert.deepEqual(parseJson('{"a":[1,2,],"b":"x" "c":3}'), { a: [1, 2], b: "x", c: 3 });
});

test("a reply with nothing to read says so in plain words and keeps the reason for the logs", () => {
  for (const text of ["", "Sorry, I can't do that."])
    assert.throws(() => parseJson(text), (e: unknown) => e instanceof UnreadableReply && !/[{}]|position/.test(e.message) && Boolean(e.cause));
});

test("an improving step is skipped only when its reply can't be read", async () => {
  assert.deepEqual(await orSkip(Promise.resolve({ edits: [] })), { edits: [] });
  assert.equal(await orSkip(Promise.reject(new UnreadableReply(new Error("x")))), null);
  await assert.rejects(orSkip(Promise.reject(new Error("529 overloaded"))), /overloaded/);
});
