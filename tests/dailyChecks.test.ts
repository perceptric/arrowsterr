// The daily checks: started once per brand and day (worker/handlers.ts), and read in full however many rivals a brand has.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Job } from "../src/lib/jobs.ts";
import { fakeDb, flaky, type FakeDb } from "./fakeDb.ts";

process.env.SUPABASE_URL = "https://db.test";
process.env.SUPABASE_SECRET_KEY = "test";
process.env.OPENAI_API_KEY = "test";
process.env.DATAFORSEO_LOGIN = "test";
process.env.DATAFORSEO_PASSWORD = "test";
register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));

let queued: { kind: string; payload: { brandId: string } }[] = [];
let sent: { event: string; visibility: number }[] = [];
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.startsWith("https://hook.test")) sent.push(JSON.parse(String(init?.body)));
  if (url.startsWith("https://db.test/rest/v1/jobs")) queued.push(...JSON.parse(String(init?.body)));
  return Response.json(url.includes("/rpc/") ? null : []);
}) as typeof fetch;

const { schedule } = await import("../src/lib/worker/handlers.ts");
const { afterDaily } = await import("../src/lib/integrations.ts");
const as = (db: FakeDb) => db as unknown as SupabaseClient;
const JOB = { id: 1, kind: "schedule", payload: {}, attempts: 1, max_attempts: 2 } as Job;
const now = new Date();
const today = now.toISOString().slice(0, 10);

const brandRow = (id: string) => ({ id, workspace_id: "w1", name: id, domain: `${id}.com`, prompts: ["best crm"], daily: true, created_at: "2026-01-01" });
const runRow = (brand: string, i = 0) => ({ id: `r${String(i).padStart(5, "0")}`, brand_id: brand, source: "daily", status: "done", at: now.toISOString() });
const checksFor = (id: string) => queued.filter((q) => q.kind === "check" && q.payload.brandId === id).length;
// Every brand's slot has passed at 23:59, so the tests don't depend on the time they run.
const late = (t: { mock: typeof import("node:test").mock }) => t.mock.method(Date.prototype, "getUTCHours", () => 23);

test("a due brand gets one run", async (t) => {
  late(t);
  queued = [];
  const db = fakeDb({ brands: [brandRow("b1")] });
  await schedule(as(db), JOB);
  assert.equal(db.tables.runs.length, 1);
  assert.ok(checksFor("b1") > 0);
  await schedule(as(db), JOB);
  assert.equal(db.tables.runs.length, 1);
});

test("when today's runs can't be read, nothing is started", async (t) => {
  late(t);
  queued = [];
  const db = flaky(fakeDb({ brands: [brandRow("b1")], runs: [runRow("b1")] }), (table, op) => table === "runs" && op === "select");
  await assert.rejects(schedule(as(db), JOB), /database is down/);
  assert.equal(db.tables.runs.length, 1);
  assert.equal(checksFor("b1"), 0);
});

test("a brand past the first 1,000 runs of the day isn't checked again", async (t) => {
  late(t);
  queued = [];
  const db = fakeDb({ brands: [brandRow("b1")], runs: [...Array.from({ length: 1000 }, (_, i) => runRow("other", i)), runRow("b1", 1000)] });
  await schedule(as(db), JOB);
  assert.equal(db.tables.runs.length, 1001);
  assert.equal(checksFor("b1"), 0);
});

test("a run another worker just started is left alone, and the next brand still gets its own", async (t) => {
  late(t);
  queued = [];
  const db = fakeDb({ brands: [brandRow("b1"), brandRow("b2")] });
  const from = db.from;
  db.from = ((table: string) => {
    const q = from(table);
    if (table !== "runs") return q;
    const insert = q.insert;
    q.insert = (r) => {
      insert(r);
      if ((r as { brand_id: string }).brand_id === "b1") q.then = (ok) => Promise.resolve({ data: null, error: { message: "duplicate key value", code: "23505" } }).then(ok);
      return q;
    };
    return q;
  }) as FakeDb["from"];
  await schedule(as(db), JOB);
  assert.equal(checksFor("b1"), 0);
  assert.ok(checksFor("b2") > 0);
});

test("a brand with many rivals gets its real visibility", async () => {
  sent = [];
  const metrics = [];
  for (let d = 9; d >= 0; d--) {
    const day = new Date(Date.parse(`${today}T00:00:00Z`) - d * 864e5).toISOString().slice(0, 10);
    for (const engine of ["ChatGPT", "Claude", "Gemini", "Perplexity"]) {
      const row = (named: string, mentions: number) => ({ brand_id: "b1", day, engine, named, is_you: named === "Zed", answers: 10, mentions });
      metrics.push(row("", 0), row("Zed", 5), ...Array.from({ length: 30 }, (_, i) => row(`Rival ${String(i).padStart(2, "0")}`, 1)));
    }
  }
  const db = fakeDb({ brands: [{ id: "b1", name: "Zed", domain: "zed.com" }], daily_metrics: metrics, webhooks: [{ id: "h1", workspace_id: "w1", url: "https://hook.test/a", event: "daily.result" }] });
  await afterDaily(as(db), "w1", "b1", today);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].visibility, 50);
});

test("when the numbers can't be read, no wrong ones are sent", async () => {
  sent = [];
  const db = flaky(fakeDb({ brands: [{ id: "b1", name: "Zed", domain: "zed.com" }], webhooks: [{ id: "h1", workspace_id: "w1", url: "https://hook.test/a", event: "*" }] }), (table) => table === "daily_metrics");
  await assert.rejects(afterDaily(as(db), "w1", "b1", today), /database is down/);
  assert.deepEqual(sent, []);
});

test("123 allows one daily run per brand and day, and leaves the runs already there alone", () => {
  const sql = readFileSync("supabase/123_one_daily_run.sql", "utf8");
  assert.match(sql, /create unique index/);
  assert.match(sql, /where source = ''daily''/);
  assert.doesNotMatch(sql, /\bdelete\b|\bcommit;|concurrently/i);
});
