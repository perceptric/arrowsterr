import { register } from "node:module";
import { createServer } from "node:http";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));

// A stand-in for Claude: it says how many pages it was sent, or fails when told to.
let mode: "read" | "fail" | "blank" = "read";
let calls = 0;
const ai = createServer(async (q, r) => {
  let raw = "";
  for await (const c of q) raw += c;
  calls++;
  if (mode === "fail") return void r.writeHead(400, { "content-type": "application/json" }).end('{"type":"error","error":{"type":"invalid_request_error","message":"no"}}');
  const [doc] = JSON.parse(raw).messages[0].content;
  assert.equal(doc.type, "document");
  const pages = (await PDFDocument.load(doc.source.data)).getPages();
  const text = mode === "blank" ? "(blank)" : `Scanned page ${pages[0].getWidth()} of ${pages.length}`;
  r.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "x", content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } }));
});
await new Promise<void>((done) => ai.listen(0, done));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(ai.address() as { port: number }).port}`;
process.env.ANTHROPIC_API_KEY = "x";
after(() => ai.close());
const { hasScans, pageList, pdfPages, readScans } = await import("../src/lib/pdfText.ts");

/** A PDF with these pages: words, or null for a page with none. Page 1 is 301 wide, page 2 is 302, and so on. */
async function pdf(pages: (string | null)[]): Promise<string> {
  const doc = await PDFDocument.create();
  pages.forEach((t, i) => {
    const p = doc.addPage([301 + i, 400]);
    if (t) p.drawText(t, { x: 5, y: 200, size: 6 });
  });
  return doc.saveAsBase64();
}
const WORDS = "This page has plenty of real text that can be taken straight out of it.";
const read = async (base64: string) => readScans(base64, await pdfPages(base64));

test("a PDF with text on every page never asks Claude", async () => {
  calls = 0;
  const file = await pdf([WORDS, WORDS]);
  assert.equal(hasScans(await pdfPages(file)), false);
  assert.deepEqual(await read(file), { text: `${WORDS}\n\n${WORDS}` });
  assert.equal(calls, 0);
});

test("scanned pages are read one at a time and land in their place", async () => {
  mode = "read";
  calls = 0;
  assert.deepEqual(await read(await pdf([WORDS, null, WORDS, null])), { text: `${WORDS}\n\nScanned page 302 of 1\n\n${WORDS}\n\nScanned page 304 of 1` });
  assert.equal(calls, 2);
});

test("an empty page isn't a problem", async () => {
  mode = "blank";
  assert.deepEqual(await read(await pdf([WORDS, null])), { text: WORDS });
});

test("pages that couldn't be read are named, and the rest still counts", async () => {
  mode = "fail";
  const r = await read(await pdf([WORDS, null, null, null]));
  assert.equal(r.text, WORDS);
  assert.equal(r.missed, "Pages 2 to 4 of 4 are pictures that couldn't be read.");
  assert.deepEqual(await readScans("bm90IGEgcGRm", [""]), { text: "", missed: "Page 1 of 1 is a picture that couldn't be read." });
});

test("past sixty scanned pages, the ones left out are named", async () => {
  mode = "read";
  const r = await read(await pdf(Array(63).fill(null)));
  assert.equal(r.missed, "Pages 61 to 63 of 63 are pictures that couldn't be read.");
  assert.match(r.text, /Scanned page 360 of 1$/);
});

test("pages are listed as people write them", () => {
  assert.equal(pageList([1, 2, 3, 7, 9, 10]), "1 to 3, 7, 9, 10");
});
