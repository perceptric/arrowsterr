import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTitle, firstLine, titlePrompt, TITLE_CHARS } from "../src/lib/chatTitle.ts";

const LONG_WORDS = 40;
const HUGE = 5000;
const PROMPT_MAX = 2500;

test("a new chat starts with the start of its first message", () => {
  assert.equal(firstLine("Can you make it\n 12 apps"), "Can you make it 12 apps");
  const long = "word ".repeat(LONG_WORDS);
  assert.equal(firstLine(long), `${long.trim().slice(0, TITLE_CHARS)}…`);
});

test("Haiku's name is cleaned before it shows", () => {
  assert.equal(cleanTitle('"AI support pricing list."'), "AI support pricing list");
  assert.equal(cleanTitle("**Title: competitor teardown**"), "Competitor teardown");
  assert.equal(cleanTitle("\n\nMomos visibility drop\nmore text"), "Momos visibility drop");
  assert.equal(cleanTitle("one two three four five six seven eight nine"), "One two three four five six seven");
  assert.equal(cleanTitle("  ...  "), null);
  assert.equal(cleanTitle(""), null);
});

test("the first message is fenced and cut in the prompt", () => {
  const p = titlePrompt("x".repeat(HUGE));
  assert.ok(p.includes("<first_message>"));
  assert.ok(p.length < PROMPT_MAX);
});
