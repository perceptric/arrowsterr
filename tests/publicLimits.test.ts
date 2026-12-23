import { register } from "node:module";
import assert from "node:assert/strict";
import { test } from "node:test";

register("./fixtures/loader/hooks.mjs", import.meta.url);
const { clientIp } = await import("../src/lib/authGuard.ts");
const { default: config } = await import("../next.config.ts");

test("a visitor can't pick their own address", () => {
  const ask = (headers: Record<string, string>) => clientIp(new Request("https://app.test", { headers }));
  assert.equal(ask({ "x-forwarded-for": "1.1.1.1, 9.9.9.9" }), "9.9.9.9");
  assert.equal(ask({ "x-forwarded-for": "1.1.1.1", "x-real-ip": "9.9.9.9" }), "9.9.9.9");
});

test("the settings check needs CRON_SECRET", async () => {
  process.env.CRON_SECRET = "s3cret";
  const { GET } = await import("../src/app/api/setup-check/route.ts");
  for (const headers of [{}, { authorization: "Bearer nope" }] as Record<string, string>[]) {
    const res = await GET(new Request("https://app.test/api/setup-check", { headers }));
    assert.equal(res.status, 401);
    assert.deepEqual(Object.keys((await res.json()) as object), ["error"]);
  }
  delete process.env.CRON_SECRET;
  assert.equal((await GET(new Request("https://app.test/api/setup-check"))).status, 401, "closed when the secret isn't set");
});

test("every page gets the browser protections", async () => {
  const all = (await config.headers!()).find((r) => r.source === "/:path*");
  const keys = all?.headers.map((h) => h.key) ?? [];
  assert.deepEqual(keys, ["Strict-Transport-Security", "X-Content-Type-Options", "Referrer-Policy"]);
});
