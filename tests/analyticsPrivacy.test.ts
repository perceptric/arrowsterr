// PostHog never sees the words on the screen (docs/analytics.md): they include customers' Google data.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PRIVACY } from "../src/lib/analytics.ts";

const el = (tagName: string) => ({ tagName }) as Element;
const { maskAttributeFn: mask, ...replay } = PRIVACY.session_recording;

test("replays hide every word on the screen and everything typed", () => {
  assert.deepEqual(replay, { maskAllInputs: true, maskTextSelector: "*" });
});

test("replays hide tooltips, labels and link addresses", () => {
  for (const name of ["title", "aria-label", "alt", "placeholder", "value", "srcdoc"]) assert.equal(mask(name, "best crm, 1,204 clicks", el("DIV")), "***", name);
  assert.equal(mask("href", "https://customer.example/pricing", el("A")), "***");
});

test("replays keep what draws the page", () => {
  assert.equal(mask("class", "text-ui", el("DIV")), "text-ui");
  assert.equal(mask("style", "width: 40%", el("DIV")), "width: 40%");
  assert.equal(mask("href", "/_next/static/a.css", el("LINK")), "/_next/static/a.css");
});

test("clicks never carry an element's words, tooltip or address", () => {
  assert.equal(PRIVACY.mask_all_text, true);
  for (const name of ["title", "aria-label", "href"]) assert.ok(PRIVACY.autocapture.element_attribute_ignorelist.includes(name), name);
});
