// The emails that have a workflow in Claritia (src/lib/claritiaFlow.ts): a live one goes there, a draft or a broken one
// goes out as the app's own copy, a paused one goes to nobody, and nothing ever goes twice.
import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, test } from "node:test";
import { detailsOf, startFlow } from "../src/lib/claritiaFlow.ts";
import { authEmail, firstLookEmail, helpEmail, noBrandEmail, winBackEmail, type Footer } from "../src/lib/emails.ts";

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
let answers: (Response | Error)[] = [];
const calls: { path: string; body: Record<string, unknown> }[] = [];
globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
  calls.push({ path: new URL(String(url)).pathname, body: JSON.parse(String(init?.body)) });
  const a = answers.shift() ?? Response.json({ status: "queued" }, { status: 202 });
  if (a instanceof Error) throw a;
  return a;
}) as typeof fetch;
const { sendBuilt } = await import("../src/lib/email.ts");

const EVENTS = "/api/v1/events";
const SEND = "/api/v1/emails/send";
const footer: Footer = { name: "sam lee", text: "Tips.", links: [{ label: "Unsubscribe", url: "https://a.co/stop" }, { label: "Choose your emails", url: "https://a.co/e" }] };
const mail = noBrandEmail({ url: "https://a.co/onboarding" }, footer);
const paths = () => calls.map((c) => c.path);
const live = () => Response.json({ emails: [{ id: "1", status: "queued" }] }, { status: 202 });
beforeEach(() => {
  calls.length = 0;
  answers = [];
  process.env.CLARITIA_API_KEY = "k";
});

test("a live workflow gets the reader's details, and the app's own copy stays home", async () => {
  answers = [live()];
  assert.equal(await sendBuilt(["a@x.co"], mail, { "List-Unsubscribe": "<https://a.co/stop>" }, { replyTo: "help@a.co", optional: true }), true);
  assert.deepEqual(paths(), [EVENTS]);
  const { idempotency_key, ...body } = calls[0]!.body;
  assert.match(String(idempotency_key), /^flow:[0-9a-f]{64}$/);
  assert.deepEqual(body, {
    event: "tips_add_brand",
    email: "a@x.co",
    properties: { first_name: "Sam", url: "https://a.co/onboarding", sign: "Zippie and the Arrowsterr team", stop_url: "https://a.co/stop", emails_url: "https://a.co/e" },
    reply_to: "help@a.co",
    headers: { "List-Unsubscribe": "<https://a.co/stop>" },
    optional: true,
  });
});

test("a draft, or one that's refused, goes out as the app's own copy; a paused one goes to nobody", async () => {
  answers = [Response.json({ emails: [], draft: true }, { status: 202 })];
  await sendBuilt(["a@x.co"], mail);
  assert.deepEqual(paths(), [EVENTS, SEND]);
  calls.length = 0;
  answers = [Response.json({ error: { code: "missing_data" } }, { status: 400 })];
  await sendBuilt(["a@x.co"], mail);
  assert.deepEqual(paths(), [EVENTS, SEND]);
  calls.length = 0;
  answers = [Response.json({ error: { code: "workflow_paused" } }, { status: 409 })];
  assert.equal(await sendBuilt(["a@x.co"], mail), true);
  assert.deepEqual(paths(), [EVENTS]);
});

test("no answer is tried again under the same key, and never as a second copy", async () => {
  const fetch = globalThis.fetch;
  const send = { flow: mail.flow!, to: "a@x.co" };
  answers = [new Error("timeout"), live()];
  assert.equal(await startFlow(send, { fetch, waits: [0] }), "sent");
  assert.equal(calls[0]!.body.idempotency_key, calls[1]!.body.idempotency_key);
  answers = [new Response("", { status: 502 }), new Error("timeout")];
  await assert.rejects(startFlow(send, { fetch, waits: [0] }), /timeout/);
  assert.ok(paths().every((p) => p === EVENTS));
});

test("without Claritia the app sends its own copy", async () => {
  delete process.env.CLARITIA_API_KEY;
  assert.equal(await startFlow({ flow: mail.flow!, to: "a@x.co" }), "own");
  assert.equal(calls.length, 0);
});

test("each version of an email names its own workflow, and an answer that doesn't fit the words is left out", () => {
  const look = (visibility: number, youNamed: boolean) =>
    firstLookEmail({ brand: "Acme", visibility, answers: 9, top: [{ name: "Fab", visibility: 40 }], example: { engine: "ChatGPT", prompt: "best?", names: ["Fab"], youNamed }, url: "https://a.co" }, footer).flow!;
  assert.deepEqual([look(10, false).event, look(10, false).details.engine], ["tips_first_look_behind", "ChatGPT"]);
  assert.equal(look(10, true).details.engine, undefined);
  assert.deepEqual([look(60, true).event, look(60, true).details.brand1, look(60, false).details.engine], ["tips_first_look_leading", "Acme", undefined]);
  const back = (now: number) => winBackEmail({ brand: "Acme", since: new Date("2026-10-19T12:00:00Z"), before: 20, now, byEngine: [], top: [], url: "https://a.co" }, footer).flow!;
  assert.deepEqual([back(20.2).event, back(12).event, back(12).details.direction, back(30).details.direction], ["tips_win_back_steady", "tips_win_back_moved", "fell", "rose"]);
  const signed = helpEmail({ url: "https://a.co", sign: { name: "Ana Ruiz", role: "Founder" } }, footer).flow!;
  assert.deepEqual([signed.details.sign, signed.details.sign_role], ["Ana Ruiz", "Founder"]);
});

test("blank details are left out, so their lines disappear", () => {
  assert.deepEqual(detailsOf({ a: "", b: null, c: undefined, d: 0, e: " " , f: "x" }), { d: "0", f: "x" });
});

test("a sign-in email always goes: paused, late or refused, the app sends its own at once", async () => {
  const link = authEmail("magic", { url: "https://a.co/in", email: "a@x.co", code: "123456" });
  for (const a of [Response.json({ error: { code: "workflow_paused" } }, { status: 409 }), new Error("timeout"), new Response("", { status: 503 })]) {
    calls.length = 0;
    answers = [a];
    assert.equal(await sendBuilt(["a@x.co"], link, undefined, { urgent: true, timeoutMs: 100 }), true);
    assert.deepEqual(paths(), [EVENTS, SEND]);
  }
});

test("details too big for Claritia go out as the app's own copy, without a call", async () => {
  const lines = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`line${i}`, "x".repeat(2000)]));
  assert.equal(await startFlow({ flow: { event: "automation_done", details: lines }, to: "a@x.co" }), "own");
  assert.equal(calls.length, 0);
});
