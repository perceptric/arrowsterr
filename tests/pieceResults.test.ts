import test from "node:test";
import assert from "node:assert/strict";
import type { Chat } from "../src/lib/chats.ts";
import { citedBy, CLICK_DAYS, clickIds, clickPage, dailyClicks, pageBatches, readAnswer } from "../src/lib/pieceResults.ts";

const chat = (engine: string, urls: string[], text = "t") => ({ engine, prompt: "p", text, error: text ? null : "failed", brands: [], sources: urls.map((url) => ({ url, title: null })) }) as unknown as Chat;

test("28 days, oldest first, with gaps as 0", () => {
  const out = dailyClicks([{ key: "/a", day: "2026-12-20", clicks: 4 }, { key: "/a", day: "2026-11-23", clicks: 2 }, { key: "/b", day: "2026-12-20", clicks: 9 }], "/a", "2026-12-20");
  assert.equal(out.length, 28);
  assert.equal(out[27], 4);
  assert.equal(out[0], 2);
  assert.equal(out.reduce((a, b) => a + b, 0), 6);
});

test("a day before or after the window is not counted", () => {
  const out = dailyClicks([{ key: "/a", day: "2026-11-22", clicks: 3 }, { key: "/a", day: "2026-12-21", clicks: 5 }], "/a", "2026-12-20");
  assert.deepEqual(out, Array(CLICK_DAYS).fill(0));
});

test("an answer that links a page twice counts once, whatever the address looks like", () => {
  const chats = [chat("chatgpt", ["https://www.x.com/a/", "https://x.com/a#top"]), chat("gemini", ["https://x.com/b"]), chat("chatgpt", ["https://x.com/a"])];
  assert.deepEqual(citedBy(chats, "https://x.com/a"), [{ engine: "chatgpt", answers: 2 }]);
});

test("AI models come most answers first, without failed answers or odd addresses", () => {
  const page = "https://x.com/a";
  const chats = [chat("gemini", [page]), chat("claude", [page], ""), chat("chatgpt", ["not an address", page]), chat("chatgpt", [page]), chat("claude", ["http://[odd"])];
  assert.deepEqual(citedBy(chats, page), [{ engine: "chatgpt", answers: 2 }, { engine: "gemini", answers: 1 }]);
});

test("a batch of pages can never pass the 1000 rows one read returns", () => {
  const pages = Array.from({ length: 200 }, (_, i) => `/p${i}`);
  const batches = pageBatches([...pages, "/p0"]);
  assert.ok(batches.every((b) => b.length * CLICK_DAYS <= 1000));
  assert.deepEqual(batches.flat(), pages);
  assert.deepEqual(pageBatches([]), []);
});

test("a piece with no address, or one that can't be read, has no page", () => {
  assert.equal(clickPage("https://www.x.com/Blog/A/#top"), "/blog/a");
  assert.equal(clickPage("/blog/a"), "/blog/a");
  for (const bad of [null, "", "  ", "(not set)", "x.com/blog/a", "soon"]) assert.equal(clickPage(bad), null, String(bad));
});

test("only uuids the caller sent reach the query, at most 200", () => {
  const id = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
  assert.deepEqual(clickIds([id(1), "nope", 7, null, `${id(2)}x`, id(3).toUpperCase()]), [id(1), id(3).toUpperCase()]);
  assert.equal(clickIds(["nope", ...Array.from({ length: 250 }, (_, i) => id(i))])?.length, 200);
});

test("no list means every piece, but a list with nothing usable means none", () => {
  assert.equal(clickIds(undefined), undefined);
  assert.equal(clickIds(null), undefined);
  assert.deepEqual(clickIds([]), []);
  assert.deepEqual(clickIds(["nope"]), []);
  assert.deepEqual(clickIds("00000000-0000-4000-8000-000000000001"), []);
});

test("each answer about clicks reads as what it is", () => {
  assert.deepEqual(readAnswer({ connected: false, clicks: {} }, "p"), { state: "off" });
  assert.deepEqual(readAnswer({ connected: true, site: false, clicks: {} }, "p"), { state: "no-site" });
  assert.deepEqual(readAnswer({ connected: true, site: true, clicks: {} }, "p"), { state: "fetching" });
  assert.deepEqual(readAnswer({ connected: true, site: true, clicks: {}, to: "2026-12-20" }, "p"), { state: "missing" });
  assert.deepEqual(readAnswer({ connected: true, site: true, clicks: { p: [0, 2] }, to: "2026-12-20" }, "p"), { state: "read", days: [0, 2], to: "2026-12-20" });
});
