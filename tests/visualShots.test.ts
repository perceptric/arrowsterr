import { test } from "node:test";
import assert from "node:assert/strict";
import { fresh, SHOT_CACHE_DAYS, shotExt, shotKey, shotPath } from "../src/lib/visuals/shots.ts";
import { imagePath, sniff } from "../src/lib/writerImages.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 13);
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

const LOOK = "<frame a>";
test("shotKey ignores www, case, hash, trailing slash and utm, and keeps focus", () => {
  assert.equal(shotKey("https://WWW.Intercom.com/pricing/?utm_source=x#a", "", LOOK), shotKey("https://intercom.com/pricing", "", LOOK));
  assert.notEqual(shotKey("https://intercom.com/pricing", "Fin", LOOK), shotKey("https://intercom.com/pricing", "", LOOK));
  assert.equal(shotKey("https://intercom.com/pricing", "  FIN ", LOOK), shotKey("https://intercom.com/pricing", "fin", LOOK));
  assert.notEqual(shotKey("https://intercom.com/pricing?plan=a", "", LOOK), shotKey("https://intercom.com/pricing", "", LOOK));
  assert.match(shotKey("https://a.com", "", LOOK), /^[0-9a-f]{32}$/);
});

test("shotKey keeps the frame's look: the same page in another brand's frame is another picture", () => {
  const url = "https://intercom.com/pricing";
  assert.notEqual(shotKey(url, "Fin", LOOK), shotKey(url, "Fin", "<frame b>"));
  assert.equal(shotKey(url, "Fin", LOOK), shotKey(url, "Fin", LOOK));
});

test("shotExt reads a cached file's extension", () => {
  assert.equal(shotExt("shots/abc.webp"), "webp");
  assert.equal(shotExt("shots/abc.jpg"), "jpg");
  assert.equal(shotExt("shots/abc"), null);
});

test("shotPath keeps the file's own extension under shots/", () => {
  assert.equal(shotPath("abc", "webp"), "shots/abc.webp");
  assert.equal(shotPath("abc", "png"), "shots/abc.png");
});

test("fresh: 59 days yes, 61 days no", () => {
  assert.equal(SHOT_CACHE_DAYS, 60);
  assert.equal(fresh(ago(59), NOW), true);
  assert.equal(fresh(ago(61), NOW), false);
  assert.equal(fresh("not a date", NOW), false);
});

test("sniff accepts webp, png and jpeg", () => {
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 0]);
  assert.equal(sniff(webp), "webp");
  assert.equal(sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0])), "png");
  assert.equal(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "jpg");
  assert.equal(sniff(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x41, 0x56, 0x45, 0])), null);
});

test("imagePath takes a webp extension", () => {
  assert.equal(imagePath("w", "d", 1, 2, "webp"), "w/d/1/2.webp");
});
