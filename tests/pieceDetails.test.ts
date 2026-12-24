import assert from "node:assert/strict";
import { test } from "node:test";
import { asPlanItem, type PlanItem } from "../src/lib/contentPlan.ts";
import type { CalendarItem } from "../src/lib/db.ts";
import { detailRows, fieldIds, termsOf, webAddress } from "../src/lib/pieceDetails.ts";

const item = (p: Partial<PlanItem>) => asPlanItem({ id: "p", keyword: "best crm", status: "planned", owner: null, ...p } as CalendarItem & Partial<PlanItem>);
const basics = ["slug", "url", "stage", "secondary"];

test("Details always has the basics, and an old field only when it holds something", () => {
  assert.deepEqual(detailRows(item({}), []), basics);
  assert.deepEqual(detailRows(item({ reviewer_id: "u", labels: ["q1"], priority: null, extra: { c9: "x" } }), [{ id: "c9", name: "Angle" }]), [...basics, "reviewer", "labels", "c9"]);
  assert.deepEqual(detailRows(item({ owner: "gone@x.com", assignee_id: null }), []), [...basics, "owner"]);
});

test("every old field with something in it shows", () => {
  const full = item({ owner: "gone@x.com", reviewer_id: "u", start_date: "2026-12-01", priority: "low", labels: ["q1"], waits_on: "w", blocked_note: "Legal", theme: "Pricing", current_url: "https://x.com/a" });
  assert.deepEqual(detailRows(full, []), [...basics, "owner", "reviewer", "start", "priority", "labels", "waits", "blocked", "theme", "page"]);
});

test("the owner's old email shows only when no teammate has the piece", () => {
  assert.deepEqual(detailRows(item({ owner: "dana@x.com", assignee_id: "u" }), []), basics);
});

test("a custom field with 0 holds something, and an empty one doesn't", () => {
  const custom = [{ id: "n", name: "Words" }, { id: "e", name: "Empty" }, { id: "z", name: "Null" }];
  assert.deepEqual(detailRows(item({ extra: { n: 0, e: " ", z: null, slug: "/a" } }), custom), [...basics, "n"]);
});

test("a field that was just emptied stays while Details is open", () => {
  const custom = [{ id: "n", name: "Words" }];
  assert.deepEqual(detailRows(item({}), custom, new Set(["n", "reviewer"])), [...basics, "reviewer", "n"]);
});

test("a live link is a full web address", () => {
  assert.equal(webAddress(" https://x.com/a?b=1 "), "https://x.com/a?b=1");
  assert.equal(webAddress("HTTP://x.com"), "HTTP://x.com");
  assert.equal(webAddress("https://bücher.рф/a"), "https://bücher.рф/a");
  for (const bad of ["", "x.com/a", "/a", "javascript:alert(1)", "data:text/html,x", "ftp://x.com", "https://", "https://x.com/a b", "https://exa", "https://exa.", "https://.com", "https://localhost/a", "https://10.0.0.1/a"]) assert.equal(webAddress(bad), null, bad);
});

test("terms are split at commas and lines, once each", () => {
  assert.deepEqual(termsOf("crm, Best CRM\n crm tools ,, CRM"), ["crm", "Best CRM", "crm tools"]);
  assert.deepEqual(termsOf("  "), []);
});

test("every field a piece can have, to look for unsaved words in", () => {
  const custom = [{ id: "n", name: "Words" }];
  assert.deepEqual(fieldIds(custom), detailRows(item({}), custom, new Set(fieldIds(custom))));
  assert.ok(["url", "labels", "blocked", "n"].every((id) => fieldIds(custom).includes(id)));
});
