// The job queue's own bookkeeping (src/lib/jobs.ts) while the database has a short hiccup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

process.env.SUPABASE_URL = "https://db.test";
process.env.SUPABASE_SECRET_KEY = "test";
register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));

type Call = { fn: string; body: Record<string, unknown> };
const calls: Call[] = [];
let answer: (fn: string) => Response = () => Response.json(null);
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const fn = new URL(String(input instanceof Request ? input.url : input)).pathname.split("/").pop()!;
  calls.push({ fn, body: init?.body ? JSON.parse(String(init.body)) : {} });
  return answer(fn);
}) as typeof fetch;
const down = () => Response.json({ message: "database is down", code: "57P03" }, { status: 400 });
const count = (fn: string) => calls.filter((c) => c.fn === fn).length;

const { claim, finish, queueReady, retry } = await import("../src/lib/jobs.ts");

test("a missing jobs table means not ready, and it's asked again after the migration", async () => {
  answer = () => Response.json({ message: "Could not find the table 'public.jobs'", code: "PGRST205" }, { status: 404 });
  assert.equal(await queueReady(), false);
  answer = () => Response.json([]);
  assert.equal(await queueReady(), true);
});

test("one failed check doesn't turn the queue off", async () => {
  answer = down;
  assert.equal(await queueReady(), true);
});

test("a finished job is saved through a short hiccup", async () => {
  calls.length = 0;
  answer = () => (count("finish_job") < 2 ? down() : Response.json(null));
  await finish(1);
  assert.equal(count("finish_job"), 2);
});

test("a finished job that couldn't be saved is saved before more jobs are taken", async () => {
  answer = down;
  await finish(2);
  // Still down: nothing is taken, so job 2 can't come back and run again.
  calls.length = 0;
  await assert.rejects(claim("w", 1));
  assert.equal(count("claim_jobs"), 0);
  // Back: job 2 is saved first, once.
  answer = () => Response.json([]);
  calls.length = 0;
  await claim("w", 1);
  await claim("w", 1);
  assert.deepEqual(calls.map((c) => c.fn), ["finish_job", "claim_jobs", "claim_jobs"]);
  assert.equal(calls[0].body.p_id, 2);
});

test("a retry that can't be saved throws, so the worker knows", async () => {
  answer = down;
  await assert.rejects(retry(3, "busy", 60), /database is down/);
});
