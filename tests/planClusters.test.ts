import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { briefState, listPlanClusters, saveCluster } from "../src/lib/planClusters.ts";
import { fakeDb } from "./fakeDb.ts";

const row = { id: "c1", site_id: "s", name: "Reviews", pillar: null, owner_id: "u1", launch_on: "2027-01-05", brief: "Ours", archived_at: null, position: 1 };
const db = (rows = [row]) => {
  const fake = fakeDb({ content_clusters: rows });
  return { sb: fake as unknown as SupabaseClient, saved: () => fake.tables.content_clusters[0] };
};

/** A database that answers each read in turn, whatever is asked. */
const answers = (...list: { data?: unknown; error?: { message: string; code?: string } }[]) => {
  const query: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: null, error: null, ...list.shift() }).then(ok) };
  for (const k of ["select", "eq", "is", "order"]) query[k] = () => query;
  return { from: () => query } as unknown as SupabaseClient;
};

test("a change to a cluster saves", async () => {
  const { sb, saved } = db();
  await saveCluster(sb, "c1", { owner_id: "u2" });
  assert.equal(saved().owner_id, "u2");
});

test("a change that reaches no cluster is refused", async () => {
  await assert.rejects(saveCluster(db([]).sb, "c1", { brief: "Mine" }), /This cluster was deleted, or you can't edit it anymore\./);
});

test("a brief saves over the one it started from, and never over a newer one", async () => {
  const { sb, saved } = db();
  await saveCluster(sb, "c1", { brief: "Mine" }, "Ours");
  assert.equal(saved().brief, "Mine");
  await assert.rejects(saveCluster(sb, "c1", { brief: "Mine again" }, "Ours"), /Someone else changed the brief\./);
  assert.equal(saved().brief, "Mine");
});

test("clusters fall back to the old columns only before the new ones exist", async () => {
  const old = { id: "c1", name: "Reviews", pillar: null };
  assert.deepEqual(await listPlanClusters(answers({ error: { message: "column brief does not exist", code: "42703" } }, { data: [old] }), "s"), [{ ...old, owner_id: null, launch_on: null, brief: null }]);
});

test("a failed read of the clusters is an error, not an empty plan or an empty brief", async () => {
  const busy = { error: { message: "The database is busy." } };
  await assert.rejects(listPlanClusters(answers(busy, { data: [{ id: "c1", name: "Reviews", pillar: null }] }), "s"), /busy/);
  await assert.rejects(listPlanClusters(answers({ error: { message: "column brief does not exist", code: "42703" } }, busy), "s"), /busy/);
});

test("typed words save only while the brief they started from is still the saved one", () => {
  assert.equal(briefState(null, "Ours"), "saved");
  assert.equal(briefState({ text: "Mine", from: "Ours" }, "Ours"), "unsaved");
  assert.equal(briefState({ text: "Mine", from: "Ours" }, "Theirs"), "changed");
  assert.equal(briefState({ text: "Mine", from: "Ours" }, null), "changed");
  assert.equal(briefState({ text: "Mine", from: null }, null), "unsaved");
  // The same words as the saved ones leave nothing to choose or save.
  assert.equal(briefState({ text: " Theirs\n", from: "Ours" }, "Theirs"), "saved");
  assert.equal(briefState({ text: "  ", from: "Ours" }, null), "saved");
});
