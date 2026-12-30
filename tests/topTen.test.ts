import { test } from "node:test";
import assert from "node:assert/strict";
import type { KwSerp, SerpRow } from "../src/lib/research.ts";
import { firstOfTwo, topTen, type SerpPending, type TopTenDeps } from "../src/lib/topTen.ts";

const row = (rank: number, domain: string, more: Partial<SerpRow> = {}): SerpRow => ({ rank, url: `https://${domain}/`, domain, title: domain, sitelinks: false, traffic: null, keywords: null, aiCited: false, ...more });
const page = (rows: SerpRow[], cites: string[] = []): KwSerp => ({
  features: cites.length ? ["ai_overview"] : [],
  ads: 0,
  results: 100,
  aio: { shown: cites.length > 0, cites: cites.map((d) => ({ domain: d, url: `https://${d}/`, title: d })) },
  local: [],
  rows,
});
const after = <T>(ms: number, v: T) => new Promise<T>((r) => setTimeout(() => r(v), ms));
const fail = (ms: number, why: string) => new Promise<never>((_, no) => setTimeout(() => no(new Error(why)), ms));

function setup(over: Partial<TopTenDeps>) {
  const calls = { read: [] as boolean[], visits: 0, saved: [] as KwSerp[] };
  const seen: { serp: KwSerp; pending: SerpPending[] }[] = [];
  const base: TopTenDeps = {
    saved: async () => null,
    read: async () => page([row(1, "a.com"), row(2, "b.com")], ["b.com"]),
    visits: async (urls) => Object.fromEntries(urls.map((u) => [u, { etv: 7, count: 3 }])),
    savedVisits: async () => undefined,
    save: async (g) => void calls.saved.push(g),
    ...over,
  };
  const deps: TopTenDeps = { ...base, read: (h) => (calls.read.push(h), base.read(h)), visits: (u) => (calls.visits++, base.visits(u)) };
  return { calls, seen, run: () => topTen(deps, (serp, pending) => seen.push({ serp, pending })) };
}

test("the results show before their traffic is known", async () => {
  const { calls, seen, run } = setup({});
  const out = await run();
  assert.deepEqual(seen.map((s) => s.pending), [["traffic"]]);
  assert.equal(seen[0].serp.rows[0].traffic, null);
  assert.equal(seen[0].serp.aio.shown, true);
  assert.equal(out.rows[0].traffic, 7);
  assert.deepEqual(calls.read, [true]);
  assert.equal(calls.saved[0].rows[0].traffic, null, "traffic has its own cache");
});

test("failed traffic leaves the numbers blank", async () => {
  assert.equal((await setup({ visits: () => fail(1, "traffic") }).run()).rows[0].traffic, null);
});

test("a failed read is an error and saves nothing", async () => {
  const { calls, run } = setup({ read: () => fail(1, "google") });
  await assert.rejects(run(), /google/);
  assert.equal(calls.saved.length, 0);
});

test("fresh saved results never read Google again", async () => {
  const { calls, run } = setup({ saved: async () => ({ serp: page([row(1, "s.com")]), at: Date.now(), fresh: true }) });
  const out = await run();
  assert.equal(calls.read.length, 0);
  assert.equal(out.asOf, undefined);
  assert.equal(out.rows[0].traffic, 7);
});

const old = { serp: page([row(1, "old.com")]), at: Date.parse("2026-12-10T00:00:00Z"), fresh: false };

test("older saved results show at once with their date, then today's replace them", async () => {
  const { calls, seen, run } = setup({ saved: async () => old });
  const out = await run();
  assert.equal(seen[0].serp.asOf, "2026-12-10T00:00:00.000Z");
  assert.deepEqual(seen.map((s) => s.pending), [["refresh"], ["traffic"]]);
  assert.equal(out.asOf, undefined);
  assert.equal(out.rows[0].domain, "a.com");
  assert.deepEqual(calls.read, [false], "one read is enough when something is already on screen");
  assert.equal(calls.saved.length, 1);
});

test("when the refresh fails, the saved results stay and keep their date", async () => {
  const { calls, run } = setup({ saved: async () => old, read: () => fail(1, "google") });
  const out = await run();
  assert.equal(out.rows[0].domain, "old.com");
  assert.ok(out.asOf);
  assert.equal(calls.saved.length + calls.visits, 0);
});

test("asking twice takes the first answer, even when the other one fails, and hands over the rest", async () => {
  let n = 0;
  let rest: Promise<unknown> | null = null;
  assert.equal(await firstOfTwo<string>(() => (n++ ? after(5, "quick") : after(40, "slow")), (r) => (rest = r)), "quick");
  assert.equal(n, 2);
  assert.equal(((await rest) as unknown as unknown[]).length, 2);
  n = 0;
  assert.equal(await firstOfTwo<string>(() => (n++ ? after(10, "good") : fail(1, "bad")), () => {}), "good");
  await assert.rejects(firstOfTwo(() => fail(1, "both"), () => {}), /both/);
});
