// Drafts from outside (src/lib/drafts.ts): a pushed draft lands on its keyword's Content Plan piece, an external_id
// makes pushing again an update that keeps the old text in Version history, a sync never writes over a draft
// someone edited in the app, and a brand key's scope never reaches another brand's drafts.
import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { fakeDb } from "./fakeDb.ts";

for (const k of ["SUPABASE_SECRET_KEY", "APP_URL"]) delete process.env[k];
globalThis.fetch = (() => Promise.reject(new Error("no network in tests"))) as typeof fetch;
register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { DraftError, getDraft, listDrafts, saveDraft } = await import("../src/lib/drafts.ts");

const WS = "11111111-1111-4111-8111-111111111111";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const world = () =>
  fakeDb({
    sites: [
      { id: "site-a", workspace_id: WS, brand_id: A, domain: "alpha.com", created_at: "2026-01-01" },
      { id: "site-b", workspace_id: WS, brand_id: B, domain: "beta.io", created_at: "2026-01-02" },
    ],
    calendar_items: [{ id: "item-b", workspace_id: WS, site_id: "site-b", keyword: "beta piece", status: "planned", extra: {} }],
    docs: [{ id: "doc-b", workspace_id: WS, site_id: "site-b", calendar_item_id: "item-b", title: "Beta piece", content: { type: "doc", content: [] }, words: 0, meta: {}, external_id: "beta-ext", updated_at: "2026-01-02T00:00:00Z" }],
  });
const MD = "---\nkeyword: Best CRM for Startups\n---\n# Best CRM for startups\n\nFirst version of the text.";

test("a new draft lands on its keyword's piece, made and marked as in the writer", async () => {
  const db = world();
  const s = { db: db as never, ws: WS, brandId: null };
  const r = await saveDraft(s, { brandId: A, markdown: MD, externalId: "notes/crm.md", source: "mcp" });
  assert.equal(r.created, true);
  assert.equal(r.draft.title, "Best CRM for startups");
  const item = db.tables.calendar_items.find((i) => i.site_id === "site-a")!;
  assert.equal(item.keyword, "best crm for startups");
  assert.equal(item.status, "writing");
  assert.equal(item.source, "mcp");
  assert.ok((item.extra as { in_writer_at?: string }).in_writer_at);
  const doc = db.tables.docs.find((d) => d.external_id === "notes/crm.md")!;
  assert.equal(doc.calendar_item_id, item.id);
  assert.equal(doc.source, "mcp");
  assert.equal(doc.site_id, "site-a");
  assert.match(r.draft.app_url, new RegExp(`/content-plan\\?item=${item.id}&brand=${A}$`));
});

test("pushing again with the same external_id updates the draft and keeps the old text as a version", async () => {
  const db = world();
  const s = { db: db as never, ws: WS, brandId: null };
  const first = await saveDraft(s, { brandId: A, markdown: MD, externalId: "notes/crm.md", source: "mcp" });
  const again = await saveDraft(s, { markdown: MD.replace("First", "Second"), externalId: "notes/crm.md", source: "mcp" });
  assert.equal(again.created, false);
  assert.equal(again.draft.id, first.draft.id);
  assert.equal(db.tables.docs.filter((d) => d.site_id === "site-a").length, 1);
  assert.equal(db.tables.doc_versions.length, 1);
  assert.match(JSON.stringify(db.tables.doc_versions[0].content), /First version/);
  assert.equal(db.tables.doc_versions[0].reason, "mcp");
  const d = await getDraft(s, "notes/crm.md");
  assert.match(d.markdown ?? "", /Second version/);
});

test("a sync skips an unchanged source, and never writes over a draft edited in the app", async () => {
  const db = world();
  const s = { db: db as never, ws: WS, brandId: null };
  await saveDraft(s, { brandId: A, markdown: MD, externalId: "drive:1", sourceVersion: "v1", keepEdits: true, source: "drive" });
  const same = await saveDraft(s, { brandId: A, markdown: MD, externalId: "drive:1", sourceVersion: "v1", keepEdits: true, source: "drive" });
  assert.equal(same.skipped, "unchanged");
  const doc = db.tables.docs.find((d) => d.external_id === "drive:1")!;
  doc.updated_at = new Date(Date.now() + 60_000).toISOString();
  const edited = await saveDraft(s, { brandId: A, markdown: MD.replace("First", "Drive"), externalId: "drive:1", sourceVersion: "v2", keepEdits: true, source: "drive" });
  assert.equal(edited.skipped, "edited");
  assert.match(JSON.stringify(doc.content), /First version/);
});

test("a keyword that already has a draft is refused with that draft's id", async () => {
  const db = world();
  const s = { db: db as never, ws: WS, brandId: null };
  await assert.rejects(
    () => saveDraft(s, { brandId: B, markdown: "# Beta piece\n\nText.", source: "api" }),
    (e: unknown) => e instanceof DraftError && e.status === 409 && /doc-b/.test(e.message),
  );
});

test("a brand's scope never reaches another brand's drafts", async () => {
  const db = world();
  const onlyA = { db: db as never, ws: WS, brandId: A };
  await assert.rejects(() => getDraft(onlyA, "beta-ext"), (e: unknown) => e instanceof DraftError && e.status === 404);
  await assert.rejects(() => getDraft(onlyA, "doc-b"), (e: unknown) => e instanceof DraftError && e.status === 404);
  await assert.rejects(() => saveDraft(onlyA, { brandId: B, markdown: MD, source: "mcp" }), (e: unknown) => e instanceof DraftError && e.status === 404);
  assert.deepEqual(await listDrafts(onlyA), []);
  const all = await listDrafts({ db: db as never, ws: WS, brandId: null });
  assert.deepEqual(all.map((d) => d.id), ["doc-b"]);
});

test("a draft needs text and a brand", async () => {
  const s = { db: world() as never, ws: WS, brandId: null };
  await assert.rejects(() => saveDraft(s, { brandId: A, source: "api" }), /markdown or html/);
  await assert.rejects(() => saveDraft(s, { markdown: MD, source: "api" }), /which brand/);
});
