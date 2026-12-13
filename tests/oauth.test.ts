import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pkceOk, redirectOk } from "../src/lib/oauth.ts";

test("PKCE: the verifier must hash to the challenge", () => {
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  assert.equal(challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  assert.equal(pkceOk(verifier, challenge), true);
  assert.equal(pkceOk(verifier + "x", challenge), false);
  assert.equal(pkceOk("short", createHash("sha256").update("short").digest("base64url")), false);
});

test("redirects: https, localhost and app schemes only", () => {
  assert.equal(redirectOk("https://claude.ai/api/mcp/auth_callback"), true);
  assert.equal(redirectOk("http://localhost:6274/oauth/callback"), true);
  assert.equal(redirectOk("http://127.0.0.1:33418/callback"), true);
  assert.equal(redirectOk("cursor://anysphere.cursor-retrieval/oauth/callback"), true);
  assert.equal(redirectOk("http://evil.com/callback"), false);
  assert.equal(redirectOk("javascript:alert(1)"), false);
  assert.equal(redirectOk("data:text/html,hi"), false);
  assert.equal(redirectOk("https://claude.ai/cb#frag"), false);
  assert.equal(redirectOk("not a url"), false);
});

test("sign-in: iss and the server details use the same public address, served at the bare path only", () => {
  const read = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
  const meta = read("../src/app/.well-known/oauth-authorization-server/[[...path]]/route.ts");
  const approve = read("../src/app/api/oauth/approve/route.ts");
  assert.match(meta, /issuer: origin/);
  assert.match(meta, /const origin = originOf\(request\)/);
  assert.match(meta, /if \(path\?\.length\) return new Response\("Not found\.", \{ status: 404/);
  assert.match(approve, /searchParams\.set\("iss", originOf\(request\)\)/);
});
