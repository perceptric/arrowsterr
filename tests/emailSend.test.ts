// The app's sender (src/lib/email.ts) through Claritia: one email per person, a tip marked optional, and files too big
// for Claritia still going through Resend.
import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, test } from "node:test";

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const calls: { url: string; body: Record<string, unknown> }[] = [];
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
  return Response.json({ status: "queued" }, { status: 202 });
}) as typeof fetch;
const { sendEmail, emailReady } = await import("../src/lib/email.ts");

beforeEach(() => {
  calls.length = 0;
  process.env.CLARITIA_API_KEY = "k";
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;
});

test("each person gets their own email, with a key of their own that stays the same on a second go", async () => {
  const go = () => sendEmail(["a@x.co", "b@x.co"], "Report", "<p>1</p>", undefined, { fromName: "Acme", idempotencyKey: "s1", optional: true });
  await go();
  const first = calls.map((c) => c.body.idempotency_key);
  assert.deepEqual(calls.map((c) => [c.body.to, c.body.from, c.body.from_name, c.body.optional]), [["a@x.co", "hello@arrowsterr.com", "Acme", true], ["b@x.co", "hello@arrowsterr.com", "Acme", true]]);
  assert.equal(new Set(first).size, 2);
  calls.length = 0;
  await go();
  assert.deepEqual(calls.map((c) => c.body.idempotency_key), first);
});

test("big files go through Resend while it's set up, and without either key nothing is ready", async () => {
  process.env.RESEND_API_KEY = "re";
  await sendEmail(["a@x.co"], "Report", "<p>1</p>", undefined, { attachments: [{ filename: "a.pdf", content: "x".repeat(14_000_000) }] });
  await sendEmail(["a@x.co"], "Report", "<p>1</p>");
  assert.deepEqual(calls.map((c) => new URL(c.url).hostname), ["api.resend.com", "app.tryclaritia.com"]);
  delete process.env.RESEND_API_KEY;
  delete process.env.CLARITIA_API_KEY;
  assert.equal(emailReady(), false);
});
