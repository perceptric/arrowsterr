import assert from "node:assert/strict";
import { test } from "node:test";
import { pieceIdFor } from "../src/lib/pieceLink.ts";
import { fakeDb } from "./fakeDb.ts";

const WS = "ws";
const world = () =>
  fakeDb({
    sites: [{ id: "s1", workspace_id: WS, brand_id: "b1" }, { id: "s2", workspace_id: WS, brand_id: "b2" }, { id: "s9", workspace_id: "other", brand_id: "b9" }],
    calendar_items: [{ id: "c1", workspace_id: WS, site_id: "s1" }, { id: "c2", workspace_id: WS, site_id: "s2" }, { id: "c9", workspace_id: "other", site_id: "s9" }],
    writer_briefs: [{ id: "o1", workspace_id: WS, item_id: "c1" }, { id: "o9", workspace_id: "other", item_id: "c9" }],
    docs: [{ id: "d1", workspace_id: WS, site_id: "s2", calendar_item_id: "c2" }, { id: "d2", workspace_id: WS, site_id: "s2", calendar_item_id: null }],
  }) as never;

test("a link finds its piece by itself, its outline or its article, with the piece's brand", async () => {
  assert.deepEqual(await pieceIdFor(world(), WS, { by: "item", id: "c2" }), { kind: "piece", id: "c2", brandId: "b2" });
  assert.deepEqual(await pieceIdFor(world(), WS, { by: "brief", id: "o1" }), { kind: "piece", id: "c1", brandId: "b1" });
  assert.deepEqual(await pieceIdFor(world(), WS, { by: "doc", id: "d1" }), { kind: "piece", id: "c2", brandId: "b2" });
});

test("an article with no piece is itself", async () => {
  assert.deepEqual(await pieceIdFor(world(), WS, { by: "doc", id: "d2" }), { kind: "doc", id: "d2", brandId: "b2" });
});

test("what's gone, or in another workspace, is gone", async () => {
  for (const link of [{ by: "item", id: "c9" }, { by: "brief", id: "o9" }, { by: "item", id: "x" }, { by: "brief", id: "x" }, { by: "doc", id: "x" }] as const)
    assert.deepEqual(await pieceIdFor(world(), WS, link), { kind: "gone" }, `${link.by} ${link.id}`);
});

test("a failed read is an error and never gone, but a cut id is gone", async () => {
  const failing = (error: { message: string; code?: string }) => {
    const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error }) };
    return { from: () => q } as never;
  };
  await assert.rejects(pieceIdFor(failing({ message: "timeout" }), WS, { by: "item", id: "c1" }), /timeout/);
  assert.deepEqual(await pieceIdFor(failing({ message: "invalid input syntax for type uuid", code: "22P02" }), WS, { by: "item", id: "c1" }), { kind: "gone" });
});
