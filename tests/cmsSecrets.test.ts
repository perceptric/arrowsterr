import { register } from "node:module";
import assert from "node:assert/strict";
import { test } from "node:test";

register("./fixtures/loader/hooks.mjs", import.meta.url);
process.env.GOOGLE_TOKEN_KEY = "test-key";
const { openConfig, sealConfig, sealOldSites } = await import("../src/lib/cmsSecrets.ts");
const { freshConfig } = await import("../src/lib/cmsTokens.ts");
const { saveSite } = await import("../src/lib/oauthAnswer.ts");

type Row = { id: string; kind?: string; config: Record<string, string> };

/** Just enough of the database client for cms_connections: select, update and insert with eq and is filters. */
function db(rows: Row[]) {
  const from = () => {
    let patch: Partial<Row> | null = null;
    const filters: ((r: Row) => boolean)[] = [];
    const run = () => {
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (patch) hit.forEach((r) => Object.assign(r, patch));
      return { data: structuredClone(hit), error: null };
    };
    const q = {
      select: () => q,
      limit: () => q,
      update: (p: Partial<Row>) => ((patch = p), q),
      insert: async (r: Omit<Row, "id">) => (rows.push({ id: `new-${rows.length}`, ...r }), { error: null }),
      eq: (k: string, v: unknown) => (k === "id" && filters.push((r) => r.id === v), q),
      is: (k: string) => (k === "config->>sealed" && filters.push((r) => r.config.sealed === undefined), q),
      maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
    };
    return q;
  };
  return { from } as never;
}

const WP = { siteUrl: "https://acme.com", username: "ana", password: "abcd efgh" };

test("a site's keys are saved encrypted, and come back the same", () => {
  const saved = sealConfig(WP);
  assert.deepEqual(Object.keys(saved), ["sealed"]);
  assert.ok(!JSON.stringify(saved).includes("abcd"));
  assert.notEqual(saved.sealed, sealConfig(WP).sealed, "the same keys never look the same twice");
  assert.deepEqual(openConfig(saved), WP);
});

test("a site saved before keys were encrypted still works", () => {
  assert.deepEqual(openConfig(WP), WP);
  assert.deepEqual(openConfig(null), {});
});

test("changed keys and a changed server key are refused with a clear message", () => {
  const { sealed } = sealConfig(WP);
  const bad = sealed.slice(0, -4) + (sealed.endsWith("AAAA") ? "BBBB" : "AAAA");
  assert.throws(() => openConfig({ sealed: bad }), /Connect the site again/);
  process.env.GOOGLE_TOKEN_KEY = "another-key";
  assert.throws(() => openConfig({ sealed }), /Connect the site again/);
  process.env.GOOGLE_TOKEN_KEY = "test-key";
});

test("old sites are encrypted once, and encrypted ones are left alone", async () => {
  const done = sealConfig({ token: "t" });
  const rows: Row[] = [{ id: "old", config: { ...WP } }, { id: "done", config: { ...done } }];
  assert.equal(await sealOldSites(db(rows)), 1);
  assert.deepEqual(Object.keys(rows[0].config), ["sealed"]);
  assert.deepEqual(openConfig(rows[0].config), WP);
  assert.deepEqual(rows[1].config, done);
  assert.equal(await sealOldSites(db(rows)), 0);
});

test("a renewed token is saved encrypted", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ access_token: "new", refresh_token: "r2", expires_in: 3600 }));
  const rows: Row[] = [{ id: "s", kind: "hubspot", config: sealConfig({ token: "old", refreshToken: "r1", expiresAt: "2020-01-01T00:00:00Z", blogId: "9" }) }];
  const c = await freshConfig(db(rows), { id: "s", kind: "hubspot", config: rows[0].config });
  assert.equal(c.token, "new");
  assert.deepEqual(Object.keys(rows[0].config), ["sealed"]);
  assert.equal(openConfig(rows[0].config).refreshToken, "r2");
});

test("signing in again updates the same site, even next to one whose keys can't be read", async () => {
  const rows: Row[] = [{ id: "lost", config: { sealed: "a.b.c" } }, { id: "s", config: sealConfig({ shop: "acme", token: "1" }) }];
  await saveSite(db(rows), { workspaceId: "w", brandId: "b" }, "shopify", "Acme", { shop: "acme", token: "2" }, (old) => old.shop === "acme");
  assert.equal(rows.length, 2);
  assert.equal(openConfig(rows[1].config).token, "2");
});

test("every read of a site's keys goes through openConfig or freshConfig", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
  const bad = files.filter((f) => {
    const s = readFileSync(`src/${f}`, "utf8");
    return /from\("cms_connections"\)\.select\("[^"]*\bconfig\b/.test(s) && !/openConfig|freshConfig/.test(s);
  });
  assert.deepEqual(bad, []);
});
