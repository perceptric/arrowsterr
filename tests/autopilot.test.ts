// The Writer's Autopilot marks its day on the site's profile (zippieWriter.ts). A failed read must never empty that profile.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeDb, flaky } from "./fakeDb.ts";

delete process.env.SUPABASE_SECRET_KEY;
globalThis.fetch = (() => Promise.reject(new Error("no network in tests"))) as typeof fetch;
register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { runAutopilots } = await import("../src/lib/zippieWriter.ts");

const NOW = new Date("2026-12-28T12:00:00Z");
const profile = () => ({ knowledge: "What we know", products: ["CRM"], topicBank: ["crm"], autopilot: { on: true, cadence: "daily", hour: 8, count: 1, stop: "draft", after: "keep", by: "u1", lastRun: null } });
const seed = () => fakeDb({ sites: [{ id: "s1", workspace_id: "w1", brand_id: null, profile: profile(), "profile->autopilot->>on": "true" }], workspaces: [{ id: "w1", timezone: "UTC" }] });
type Saved = { profile: ReturnType<typeof profile> };

test("a due site is marked for the day and keeps the rest of its profile", async () => {
  const db = seed();
  await runAutopilots(db as unknown as SupabaseClient, NOW);
  const saved = (db.tables.sites[0] as unknown as Saved).profile;
  assert.equal(saved.autopilot.lastRun, "2026-12-28");
  assert.equal(saved.knowledge, "What we know");
});

test("when the second read of the site fails, its profile stays as it was", async () => {
  let reads = 0;
  const db = flaky(seed(), (table, op) => table === "sites" && op === "select" && ++reads === 2);
  await runAutopilots(db as unknown as SupabaseClient, NOW);
  assert.deepEqual((db.tables.sites[0] as unknown as Saved).profile, profile());
});

test("when the day can't be marked, nothing is written, so it can't start again every 10 minutes", async () => {
  const db = flaky(seed(), (table, op) => table === "sites" && op === "update");
  await runAutopilots(db as unknown as SupabaseClient, NOW);
  assert.equal(db.tables.ask_threads?.length ?? 0, 0);
});

test("when the time zone can't be read, the site waits, so it never runs twice around midnight", async () => {
  const db = flaky(seed(), (table) => table === "workspaces");
  await runAutopilots(db as unknown as SupabaseClient, NOW);
  assert.deepEqual((db.tables.sites[0] as unknown as Saved).profile, profile());
});
