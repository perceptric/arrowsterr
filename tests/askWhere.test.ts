import { test } from "node:test";
import assert from "node:assert/strict";
import { whereText } from "../src/lib/askWhere.ts";

test("an open outline names its title and Calendar piece and points at the writer tools", () => {
  const t = whereText({ brand: "Momos", page: "Drafts", id: "b1", kind: "outline", item: "i1", title: "6 Best Freshdesk Alternatives in 2026" });
  assert.match(t, /Drafts page with the brand Momos/);
  assert.match(t, /outline for "6 Best Freshdesk Alternatives in 2026"/);
  assert.match(t, /item_id is i1/);
  assert.match(t, /writing_status/);
  assert.match(t, /edit_outline/);
  assert.match(t, /"It", "this"/);
});

test("an open draft gives read_draft its id", () => {
  const t = whereText({ brand: "Momos", page: "Drafts", id: "d1", kind: "draft", title: "A post" });
  assert.match(t, /draft "A post" \(id d1/);
  assert.doesNotMatch(t, /edit_outline/);
});

test("with nothing open, only the page and brand", () => {
  const t = whereText({ brand: null, page: "Prompts" });
  assert.equal(t, "The person is on the Prompts page. Start from that brand and page unless they say otherwise.");
});

test("a piece with nothing written yet gives its Content Plan id", () => {
  const t = whereText({ brand: "Momos", page: "Content plan", id: "i1", kind: "piece", item: "i1", title: "crm tools" });
  assert.match(t, /"crm tools" on the Content plan, with nothing written yet/);
  assert.match(t, /item_id is i1/);
  assert.doesNotMatch(t, /the draft "crm tools"/);
});
