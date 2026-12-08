// Drafts from outside (src/lib/draftConvert.ts): Markdown, HTML, Google Docs and Word files become the editor's
// document with their headings, lists, tables, marks and links, and nothing unsafe gets through.
import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import { docxToHtml, driveFolderId, fileToDoc, frontMatter, googleDocId, htmlToDoc, markdownToDoc } from "../src/lib/draftConvert.ts";
import type { PmNode } from "../src/lib/docHtml.ts";

const types = (d: PmNode) => (d.content ?? []).map((n) => n.type);
const text = (n: PmNode): string => (n.type === "text" ? (n.text ?? "") : (n.content ?? []).map(text).join(""));

test("Markdown: front matter, headings, marks, links, lists, tables, quotes, code, rules and images", () => {
  const md = [
    "---",
    "title: Best CRM for startups",
    "keyword: Best CRM for Startups",
    "description: How to pick one.",
    "slug: best-crm",
    "---",
    "# Best CRM for startups",
    "",
    "Intro with **bold**, *italic*, ~~old~~, `code` and a [link](https://acme.com).",
    "Same paragraph.",
    "",
    "## Pricing",
    "- One",
    "  - Nested",
    "- Two",
    "",
    "3. Third",
    "4. Fourth",
    "",
    "| Tool | Price |",
    "|---|---|",
    "| A | $1 |",
    "",
    "> Quoted",
    "",
    "```ts",
    "const x = 1;",
    "```",
    "",
    "---",
    "",
    "![Chart](https://acme.com/a.png)",
  ].join("\n");
  const r = markdownToDoc(md);
  assert.equal(r.title, "Best CRM for startups");
  assert.deepEqual(r.meta, { title: "Best CRM for startups", keyword: "Best CRM for Startups", description: "How to pick one.", slug: "best-crm" });
  assert.deepEqual(types(r.content), ["heading", "paragraph", "heading", "bulletList", "orderedList", "table", "blockquote", "codeBlock", "horizontalRule", "image"]);
  const para = r.content.content![1];
  assert.equal(text(para), "Intro with bold, italic, old, code and a link. Same paragraph.");
  const marks = (para.content ?? []).flatMap((n) => (n.marks ?? []).map((m) => m.type));
  assert.deepEqual(marks, ["bold", "italic", "strike", "code", "link"]);
  const bullets = r.content.content![3];
  assert.equal(bullets.content![0].content![1].type, "bulletList", "the nested list sits in its item");
  assert.equal(r.content.content![4].attrs?.start, 3);
  assert.equal(r.content.content![5].content![0].content![0].type, "tableHeader");
  assert.equal(r.content.content![7].attrs?.language, "ts");
  assert.ok(r.words > 10);
});

test("Markdown: raw HTML is text, and only http, https and mailto links survive", () => {
  const r = markdownToDoc("Hi <script>alert(1)</script> [bad](javascript:alert(1)) [ok](mailto:a@b.co)");
  const p = r.content.content![0];
  assert.match(text(p), /<script>alert\(1\)<\/script>/);
  const hrefs = (p.content ?? []).flatMap((n) => (n.marks ?? []).filter((m) => m.type === "link").map((m) => m.attrs?.href));
  assert.deepEqual(hrefs, ["mailto:a@b.co"]);
});

test("frontMatter leaves Markdown without it alone", () => {
  assert.deepEqual(frontMatter("# Hi\n\nText"), { meta: {}, body: "# Hi\n\nText" });
});

test("HTML: a page's article is read without its menus, scripts and footer", () => {
  const html = `<html><head><title>Page</title><script>x()</script></head><body><nav><a href="/">Home</a></nav><article><h1>Real title</h1><p>Body <strong>text</strong>.</p><img src="https://x.com/a.png" alt="A"></article><footer>Footer</footer></body></html>`;
  const r = htmlToDoc(html);
  assert.equal(r.title, "Real title");
  assert.deepEqual(types(r.content), ["heading", "paragraph", "image"]);
  assert.doesNotMatch(JSON.stringify(r.content), /Home|Footer|x\(\)/);
});

test("HTML: a Google Doc's bold and italic spans keep their look, and Google's link wrapper is undone", () => {
  const html = `<html><head><title>Doc</title><style>.c1{font-weight:700}</style></head><body><p><span style="font-weight:700">Bold</span> <span style="font-style:italic">it</span> <a href="https://www.google.com/url?q=https://acme.com/x&amp;sa=D">acme</a></p></body></html>`;
  const p = htmlToDoc(html).content.content![0];
  const byText = Object.fromEntries((p.content ?? []).map((n) => [n.text, (n.marks ?? []).map((m) => (m.type === "link" ? `link:${m.attrs?.href}` : m.type))]));
  assert.deepEqual(byText.Bold, ["bold"]);
  assert.deepEqual(byText.it, ["italic"]);
  assert.deepEqual(byText.acme, ["link:https://acme.com/x"]);
});

test("HTML with no text is one empty paragraph and the title falls back", () => {
  const r = htmlToDoc("<div></div>", { title: "From file" });
  assert.equal(r.title, "From file");
  assert.deepEqual(r.content, { type: "doc", content: [{ type: "paragraph" }] });
  assert.equal(r.words, 0);
});

const docx = (body: string, extra: Record<string, string> = {}) =>
  zipSync({ "word/document.xml": strToU8(`<?xml version="1.0"?><w:document xmlns:w="w" xmlns:r="r"><w:body>${body}</w:body></w:document>`), ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])) });

test("Word: Title and Heading styles, bold and italic runs, links, bullets, numbered lists and tables", () => {
  const p = (style: string, runs: string, num = "") => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${num ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${num}"/></w:numPr>` : ""}</w:pPr>${runs}</w:p>`;
  const r = (t: string, pr = "") => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ""}<w:t xml:space="preserve">${t}</w:t></w:r>`;
  const body = [
    p("Title", r("My title")),
    p("Heading2", r("Section")),
    p("", r("Bold", "<w:b/>") + r(" and ") + r("not bold", '<w:b w:val="0"/>') + r(" ") + r("it", "<w:i/>") + ` <w:hyperlink r:id="rId9">${r("link")}</w:hyperlink>`),
    p("", r("Bullet"), "1"),
    p("", r("Step"), "2"),
    `<w:tbl><w:tr><w:tc>${p("", r("A"))}</w:tc><w:tc>${p("", r("B"))}</w:tc></w:tr></w:tbl>`,
  ].join("");
  const numbering = `<w:numbering xmlns:w="w"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
  const rels = `<Relationships><Relationship Id="rId9" Target="https://acme.com"/></Relationships>`;
  const html = docxToHtml(docx(body, { "word/numbering.xml": numbering, "word/_rels/document.xml.rels": rels }));
  assert.equal(html, '<h1>My title</h1><h2>Section</h2><p><strong>Bold</strong> and not bold <em>it</em><a href="https://acme.com">link</a></p><ul><li>Bullet</li></ul><ol><li>Step</li></ol><table><tr><td>A</td><td>B</td></tr></table>');
  const d = fileToDoc("my-file.docx", docx(body, { "word/numbering.xml": numbering, "word/_rels/document.xml.rels": rels }));
  assert.equal(d.title, "My title");
});

test("Word: a file that isn't a Word document says so", () => {
  assert.throws(() => docxToHtml(strToU8("not a zip")), /isn't a Word document/);
  assert.throws(() => docxToHtml(zipSync({ "a.txt": strToU8("x") })), /isn't a Word document/);
});

test("fileToDoc picks the reader by extension and refuses other files", () => {
  assert.equal(fileToDoc("notes.md", strToU8("# Hello\n\nWorld")).title, "Hello");
  assert.equal(fileToDoc("page.html", strToU8("<p>No heading here</p>")).title, "page");
  assert.equal(fileToDoc("plain_note.txt", strToU8("Just text")).title, "plain note");
  assert.throws(() => fileToDoc("sheet.xlsx", strToU8("x")), /Upload a \.docx/);
});

test("Google links: doc ids and folder ids from links or bare ids", () => {
  const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
  assert.equal(googleDocId(`https://docs.google.com/document/d/${id}/edit?tab=t.0`), id);
  assert.equal(googleDocId(`https://docs.google.com/document/u/1/d/${id}/edit`), id);
  assert.equal(googleDocId(id), id);
  assert.equal(googleDocId("https://example.com/doc"), null);
  assert.equal(driveFolderId("https://drive.google.com/drive/u/0/folders/1AbCdEfGhIj?usp=sharing"), "1AbCdEfGhIj");
  assert.equal(driveFolderId("https://drive.google.com/file/d/x"), null);
});
