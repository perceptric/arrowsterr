import { test } from "node:test";
import assert from "node:assert/strict";
import type { PmNode } from "../src/lib/docHtml.ts";
import { docToHtml } from "../src/lib/docHtml.ts";
import { htmlToBlocks } from "../src/lib/wpConvert.ts";
import { mediaName, publishToWp, type Pub, type PubStore, type Wp } from "../src/lib/wpSync.ts";
import { visualChecks } from "../src/lib/visuals/checks.ts";

const doc = (...content: PmNode[]): PmNode => ({ type: "doc", content });
const img = (attrs: Record<string, unknown>): PmNode => ({ type: "image", attrs });
const note = (kind: string): PmNode => ({ type: "note", attrs: { kind }, content: [{ type: "paragraph", content: [{ type: "text", text: "secret" }] }] });
const captioned = { src: "https://x/a.webp", alt: "A", caption: "Intercom pricing page, December 2026", width: 1600, height: 1000 };

test("docHtml writes a figure with figcaption for a captioned image", () => {
  assert.match(
    docToHtml(doc(img(captioned))),
    /<figure><img src="https:\/\/x\/a\.webp" alt="A" width="1600" height="1000" loading="lazy"><figcaption>Intercom pricing page, December 2026<\/figcaption><\/figure>/,
  );
});

test("docHtml writes a bare img without a caption, and escapes alt and caption", () => {
  assert.equal(docToHtml(doc(img({ src: "https://x/a.webp", alt: 'Say "hi"', width: 10, height: 5 }))), '<img src="https://x/a.webp" alt="Say &quot;hi&quot;" width="10" height="5" loading="lazy">');
  assert.match(docToHtml(doc(img({ src: "https://x/a.webp", alt: "A", caption: "a < b & c" }))), /<figcaption>a &lt; b &amp; c<\/figcaption>/);
  assert.equal(docToHtml(doc(img({ src: "https://x/a.webp", alt: "A" }))), '<img src="https://x/a.webp" alt="A" loading="lazy">');
});

test("docHtml never exports visual notes", () => {
  assert.equal(docToHtml(doc(note("visual"), img(captioned))).includes("secret"), false);
});

test("the WordPress block keeps the caption", () => {
  const { content } = htmlToBlocks(docToHtml(doc(img(captioned))), { plugin: false });
  assert.match(content, /wp-block-image/);
  assert.match(content, /<figcaption class="wp-element-caption">Intercom pricing page, December 2026<\/figcaption>/);
});

test("mediaName makes a file name from alt text", () => {
  assert.equal(mediaName("Intercom's pricing page, with Fin", "https://x/3.webp"), "intercoms-pricing-page-with-fin");
  assert.equal(mediaName("", "https://x/photo_1.webp"), "photo_1");
  assert.equal(mediaName("!!!", "https://x/3.webp"), "3");
  assert.ok(mediaName("word ".repeat(40), "https://x/3.webp").length <= 60);
  assert.equal(mediaName("", "data:image/png;base64,AAAA"), "image");
});

test("visualChecks counts the featured image, visuals, notes and weak alt text", () => {
  const clean = visualChecks(doc(img({ src: "https://x/a.webp", alt: "A chart of costs" })), { image: "https://x/hero.webp" });
  assert.deepEqual(clean, [
    { label: "Featured image", value: "Set", state: "ok" },
    { label: "Visuals", value: "1 image", state: "info" },
    { label: "Visual notes", value: "None left", state: "ok" },
    { label: "Alt text", value: "All 1 images have alt text", state: "ok" },
  ]);
  const bad = visualChecks(doc(note("visual"), img({ src: "https://x/shot-1.webp", alt: "shot-1.webp" }), img({ src: "https://x/b.webp", alt: "" })), {});
  assert.equal(bad.find((c) => c.label === "Featured image")?.state, "warn");
  assert.equal(bad.find((c) => c.label === "Visual notes")?.state, "warn");
  assert.equal(bad.find((c) => c.label === "Alt text")?.value, "2 of 2 images need alt text");
  assert.equal(bad.find((c) => c.label === "Alt text")?.state, "warn");
});

test("publishToWp reads alt text from the img whose src matches, and the featured image gets imageAlt", async () => {
  const uploads: [string, string][] = [];
  const wp: Wp = {
    siteUrl: "https://blog.example.com",
    req: async (_m, path) => (path.includes("plugin") ? { status: 404, data: {} } : { status: 200, data: { id: 1, link: "https://blog.example.com/p/", status: "draft", modified_gmt: "2026-10-01T00:00:00", title: { raw: "T" } } }),
    upload: async (src, alt) => (uploads.push([src, alt]), { id: uploads.length, url: `https://blog.example.com/u/${uploads.length}.webp` }),
  };
  const pub = { id: "p", workspace_id: "w", doc_id: "d", connection_id: "c", remote_id: null, url: null, remote_status: null, remote_modified: null, pushed_modified: null, mode: null, scheduled_for: null, options: {}, media: {}, creating_since: null, last_error: null, pushed_at: null, synced_at: null } as Pub;
  const store: PubStore = { get: async () => pub, byId: async () => pub, ensure: async () => pub, lock: async () => true, update: async () => {} };
  const html = '<p><img src="https://cdn.x/a.webp" alt="First"></p><p><img src="https://cdn.x/b.webp" alt="Second"></p>';
  await publishToWp(wp, store, { workspaceId: "w", docId: "d", connectionId: "c", title: "Post title", html, mode: "draft", options: { image: "https://cdn.x/hero.webp", imageAlt: "Hero alt" } }).catch(() => {});
  assert.deepEqual(uploads, [["https://cdn.x/hero.webp", "Hero alt"], ["https://cdn.x/a.webp", "First"], ["https://cdn.x/b.webp", "Second"]]);
  uploads.length = 0;
  await publishToWp(wp, store, { workspaceId: "w", docId: "d", connectionId: "c", title: "Post title", html: "<p>x</p>", mode: "draft", options: { image: "https://cdn.x/hero.webp" } }).catch(() => {});
  assert.deepEqual(uploads, [["https://cdn.x/hero.webp", "Post title"]]);
});

test("visualChecks survives an image address with a malformed escape", () => {
  const out = visualChecks(doc(img({ src: "https://x/100%.png", alt: "100%.png" }), img({ src: "https://x/100%.png", alt: "Pricing" })), {});
  assert.equal(out.find((c) => c.label === "Alt text")?.value, "1 of 2 images need alt text");
});
