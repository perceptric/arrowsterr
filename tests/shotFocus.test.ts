import { test } from "node:test";
import assert from "node:assert/strict";
import { focusClip, isProxyError, shotContextOptions } from "../scripts/shotFocus.mjs";

const PAGE = { width: 1440, height: 5000 };

test("focusClip pads above, keeps full width and stays in the page", () => {
  assert.deepEqual(focusClip({ x: 200, y: 2000, width: 600, height: 300 }, PAGE), { x: 0, y: 1920, width: 1440, height: 900 });
  assert.deepEqual(focusClip({ x: 0, y: 40, width: 100, height: 100 }, PAGE).y, 0);
  assert.equal(focusClip({ x: 0, y: 100, width: 100, height: 3000 }, PAGE).height, 1400);
  assert.equal(focusClip({ x: 0, y: 4800, width: 100, height: 100 }, PAGE).y + 900 <= 5000, true);
});

test("shotContextOptions: the proxy is there only when set; timezone and language always", () => {
  const direct = shotContextOptions("");
  assert.equal("proxy" in direct, false);
  assert.equal(direct.timezoneId, "America/New_York");
  assert.deepEqual(direct.extraHTTPHeaders, { "Accept-Language": "en-US,en;q=0.9" });
  assert.equal("proxy" in shotContextOptions(undefined), false);
  const proxied = shotContextOptions("http://203.0.113.5:3128");
  assert.deepEqual(proxied.proxy, { server: "http://203.0.113.5:3128" });
  assert.equal(proxied.timezoneId, "America/New_York");
  assert.equal(proxied.locale, "en-US");
});
test("isProxyError: only proxy failures count, not a page that answers 4xx", () => {
  assert.equal(isProxyError(new Error("page.goto: net::ERR_PROXY_CONNECTION_FAILED at https://a")), true);
  assert.equal(isProxyError(new Error("net::ERR_TUNNEL_CONNECTION_FAILED")), true);
  assert.equal(isProxyError(new Error("net::ERR_NO_SUPPORTED_PROXIES")), true);
  assert.equal(isProxyError(new Error("Timeout 20000ms exceeded")), false);
  assert.equal(isProxyError("The page answered 403."), false);
});
