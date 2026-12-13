// Drafts from outside (docs/drafts-api.md): Markdown, HTML and Word files turned into the editor's document
// (docs.content, ProseMirror JSON), so a draft pushed from someone's own AI or imported from a file opens in Drafts
// like one the writer made. Pure: no network. Shared by the server and tests.
//
// What comes through: headings, paragraphs, bold, italic, underline, strike, code, links, line breaks, bullet and
// numbered lists (nested too), tables, quotes, code blocks, rules and images. Scripts, styles, forms and page chrome
// are dropped. Google's link wrapper (google.com/url?q=...) is undone, and a Google Doc's bold and italic spans keep
// their look.

import { unzipSync } from "fflate";
import { DOMParser, parseHTML } from "linkedom";
import { docWords } from "./articleGrid.ts";
import type { PmNode } from "./docHtml.ts";

type Mark = { type: string; attrs?: Record<string, unknown> };
type El = { tagName: string; childNodes: ArrayLike<Nd>; getAttribute: (n: string) => string | null; textContent: string | null; children: ArrayLike<El> };
type Nd = { nodeType: number; textContent: string | null } & Partial<El>;

/** What a converter hands back: the title it found, the editor's document and its word count. */
export type Converted = { title: string; content: PmNode; words: number; meta: DraftFrontMatter };
/** Front matter a Markdown draft can start with, between --- lines. */
export type DraftFrontMatter = { title?: string; keyword?: string; description?: string; slug?: string; metaTitle?: string };

const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "IFRAME", "FORM", "BUTTON", "INPUT", "SELECT", "TEXTAREA", "SVG", "NAV", "FOOTER", "HEAD", "META", "LINK", "TITLE", "ASIDE"]);
const INLINE = new Set(["A", "B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "CODE", "SPAN", "BR", "SUB", "SUP", "MARK", "SMALL", "ABBR", "CITE", "Q", "TIME", "LABEL", "FONT", "IMG"]);
const LINK = { target: "_blank", rel: "noopener noreferrer nofollow" };
const CAPTION_CHARS = 300;

export const countWords = (content: PmNode) => docWords(content);
const empty = (): PmNode => ({ type: "doc", content: [{ type: "paragraph" }] });

/** A safe link: http, https or mailto. Google's redirect wrapper gives back the real address. */
function cleanHref(raw: string | null): string | null {
  let href = (raw ?? "").trim();
  if (!href) return null;
  try {
    const u = new URL(href, "https://x.invalid");
    if (/(^|\.)google\.com$/.test(u.hostname) && u.pathname === "/url" && u.searchParams.get("q")) href = u.searchParams.get("q")!;
  } catch {
    return null;
  }
  return /^(https?:|mailto:)/i.test(href) ? href.slice(0, 2000) : null;
}

/** A Google Doc writes bold and italic as styles on spans. */
function styleMarks(style: string | null): Mark[] {
  const s = (style ?? "").toLowerCase().replace(/\s+/g, "");
  const out: Mark[] = [];
  const weight = s.match(/font-weight:(\d+|bold)/)?.[1];
  if (weight === "bold" || (weight && Number(weight) >= 600)) out.push({ type: "bold" });
  if (s.includes("font-style:italic")) out.push({ type: "italic" });
  if (/text-decoration[^;]*underline/.test(s)) out.push({ type: "underline" });
  if (/text-decoration[^;]*line-through/.test(s)) out.push({ type: "strike" });
  return out;
}

const TAG_MARK: Record<string, string> = { B: "bold", STRONG: "bold", I: "italic", EM: "italic", U: "underline", S: "strike", STRIKE: "strike", DEL: "strike", CODE: "code" };

function withMark(marks: Mark[], m: Mark): Mark[] {
  return marks.some((x) => x.type === m.type) ? marks : [...marks, m];
}

/** An element's inline content: text with marks, and line breaks. Images found inline are collected for after. */
function inline(node: Nd, marks: Mark[], out: PmNode[], images: PmNode[]) {
  if (node.nodeType === 3) {
    const text = (node.textContent ?? "").replace(/[\s ]+/g, " ");
    if (text) out.push(marks.length ? { type: "text", text, marks } : { type: "text", text });
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node as El;
  const tag = el.tagName.toUpperCase();
  if (SKIP.has(tag)) return;
  if (tag === "BR") return void out.push({ type: "hardBreak" });
  if (tag === "IMG") {
    const img = imageOf(el);
    if (img) images.push(img);
    return;
  }
  let next = marks;
  if (TAG_MARK[tag]) next = withMark(next, { type: TAG_MARK[tag] });
  if (tag === "SPAN" || tag === "FONT") for (const m of styleMarks(el.getAttribute("style"))) next = withMark(next, m);
  if (tag === "A") {
    const href = cleanHref(el.getAttribute("href"));
    if (href) next = [...next.filter((m) => m.type !== "link"), { type: "link", attrs: { href, ...LINK } }];
  }
  for (const c of Array.from(el.childNodes)) inline(c, next, out, images);
}

/** Inline nodes tidied: whitespace trimmed at the ends, neighbours with the same marks joined. */
function tidy(nodes: PmNode[]): PmNode[] {
  const out: PmNode[] = [];
  for (const n of nodes) {
    const last = out.at(-1);
    if (n.type === "text" && last?.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(n.marks ?? [])) last.text += n.text ?? "";
    else out.push({ ...n });
  }
  while (out[0]?.type === "hardBreak") out.shift();
  while (out.at(-1)?.type === "hardBreak") out.pop();
  if (out[0]?.type === "text") out[0].text = out[0].text!.replace(/^\s+/, "");
  const end = out.at(-1);
  if (end?.type === "text") end.text = end.text!.replace(/\s+$/, "");
  return out.filter((n) => n.type !== "text" || n.text);
}

function imageOf(el: El): PmNode | null {
  const src = (el.getAttribute("src") ?? "").trim();
  if (!/^https?:\/\//i.test(src)) return null;
  return { type: "image", attrs: { src: src.slice(0, 2000), alt: (el.getAttribute("alt") ?? "").slice(0, 300), title: el.getAttribute("title") || null } };
}

const para = (content: PmNode[]): PmNode => (content.length ? { type: "paragraph", content } : { type: "paragraph" });

/** A run of inline children as a paragraph, plus any images that sat in it. */
function inlineBlock(nodes: Nd[]): PmNode[] {
  const out: PmNode[] = [];
  const images: PmNode[] = [];
  for (const n of nodes) inline(n, [], out, images);
  const content = tidy(out);
  return [...(content.length ? [para(content)] : []), ...images];
}

/** Block children of an element: blocks for block tags, paragraphs for runs of loose inline content. */
function blocks(parent: El): PmNode[] {
  const out: PmNode[] = [];
  let run: Nd[] = [];
  const flush = () => {
    if (run.length) out.push(...inlineBlock(run));
    run = [];
  };
  for (const c of Array.from(parent.childNodes)) {
    if (c.nodeType === 3 || (c.nodeType === 1 && INLINE.has((c as El).tagName.toUpperCase()))) {
      run.push(c);
      continue;
    }
    flush();
    if (c.nodeType === 1) out.push(...block(c as El));
  }
  flush();
  return out;
}

function list(el: El, ordered: boolean): PmNode {
  const items: PmNode[] = [];
  for (const li of Array.from(el.children)) {
    if (li.tagName.toUpperCase() !== "LI") continue;
    const content = blocks(li).filter((n) => n.type !== "image");
    items.push({ type: "listItem", content: content.length && content[0].type === "paragraph" ? content : [{ type: "paragraph" }, ...content] });
  }
  const start = Number(el.getAttribute("start"));
  return ordered ? { type: "orderedList", attrs: { start: Number.isFinite(start) && start > 0 ? start : 1 }, content: items } : { type: "bulletList", content: items };
}

function table(el: El): PmNode[] {
  const rows: PmNode[] = [];
  const walk = (e: El) => {
    for (const c of Array.from(e.children)) {
      const tag = c.tagName.toUpperCase();
      if (tag === "TR") {
        const cells = Array.from(c.children)
          .filter((td) => /^(TD|TH)$/i.test(td.tagName))
          .map((td) => {
            const inner = blocks(td).filter((n) => n.type === "paragraph");
            return { type: td.tagName.toUpperCase() === "TH" ? "tableHeader" : "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: inner.length ? inner : [{ type: "paragraph" }] };
          });
        if (cells.length) rows.push({ type: "tableRow", content: cells });
      } else if (/^(THEAD|TBODY|TFOOT)$/.test(tag)) walk(c);
    }
  };
  walk(el);
  return rows.length ? [{ type: "table", content: rows }] : [];
}

function block(el: El): PmNode[] {
  const tag = el.tagName.toUpperCase();
  if (SKIP.has(tag)) return [];
  const h = tag.match(/^H([1-6])$/);
  if (h) {
    const content = tidy(inlineOnly(el));
    return content.length ? [{ type: "heading", attrs: { level: Number(h[1]) }, content }] : [];
  }
  switch (tag) {
    case "P":
      return inlineBlock(Array.from(el.childNodes));
    case "UL":
      return [list(el, false)];
    case "OL":
      return [list(el, true)];
    case "TABLE":
      return table(el);
    case "BLOCKQUOTE": {
      const inner = blocks(el).filter((n) => n.type === "paragraph");
      return inner.length ? [{ type: "blockquote", content: inner }] : [];
    }
    case "PRE": {
      const text = (el.textContent ?? "").replace(/\n$/, "");
      return text.trim() ? [{ type: "codeBlock", attrs: { language: el.getAttribute("data-lang") || null }, content: [{ type: "text", text }] }] : [];
    }
    case "HR":
      return [{ type: "horizontalRule" }];
    case "IMG": {
      const img = imageOf(el);
      return img ? [img] : [];
    }
    case "FIGURE": {
      const imgEl = Array.from(el.children).find((c) => c.tagName.toUpperCase() === "IMG") ?? null;
      const img = imgEl ? imageOf(imgEl) : null;
      const cap = Array.from(el.children).find((c) => c.tagName.toUpperCase() === "FIGCAPTION");
      const caption = cap?.textContent?.trim().slice(0, CAPTION_CHARS);
      // The caption shows under the image and goes out as a figcaption. title still carries it, as it did before.
      if (img && caption) img.attrs = { ...img.attrs, title: caption, caption };
      return img ? [img] : blocks(el);
    }
    default:
      return blocks(el);
  }
}

function inlineOnly(el: El): PmNode[] {
  const out: PmNode[] = [];
  for (const c of Array.from(el.childNodes)) inline(c, [], out, []);
  return out;
}

/** The draft's title: its first H1, which stays in the body like the writer's own drafts. */
function titleOf(content: PmNode[], fallback: string): string {
  const h1 = content.find((n) => n.type === "heading" && n.attrs?.level === 1);
  const title = (h1?.content ?? []).map((n) => n.text ?? "").join("").trim();
  return title || fallback;
}

/**
 * HTML (a page, a Google Doc export, a CMS post body) as the editor's document. On a full page, the <article> or
 * <main> is read when there is one, so menus and footers stay out.
 */
export function htmlToDoc(html: string, opts: { title?: string } = {}): Converted {
  const { document } = parseHTML(/<html[\s>]/i.test(html) ? html : `<!doctype html><html><head></head><body>${html}</body></html>`);
  const root = (document.querySelector("article") ?? document.querySelector("main") ?? document.body) as unknown as El | null;
  const pageTitle = (document.querySelector("title")?.textContent ?? "").trim();
  const content = root ? blocks(root) : [];
  const title = titleOf(content, (opts.title ?? "").trim() || pageTitle || "Untitled");
  const doc: PmNode = content.length ? { type: "doc", content } : empty();
  return { title: title.slice(0, 300), content: doc, words: countWords(doc), meta: {} };
}

// ─────────────── Markdown ───────────────

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function mdInline(s: string): string {
  const codes: string[] = [];
  let t = s.replace(/`([^`]+)`/g, (_, c: string) => `\u0000${codes.push(c) - 1}\u0000`);
  t = esc(t)
    .replace(/!\[([^\]]*)\]\((https?:[^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, alt: string, src: string, title?: string) => `<img src="${src}" alt="${alt}"${title ? ` title="${title}"` : ""}>`)
    .replace(/\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, '<a href="$2">$1</a>')
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, "<strong>$2</strong>")
    .replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?!\*)/g, "$1<em>$2</em>")
    .replace(/(^|[^_\w])_(?=\S)([^_]*?\S)_(?!\w)/g, "$1<em>$2</em>")
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "<s>$1</s>")
    .replace(/ {2,}$/g, "<br>");
  return t.replace(/\u0000(\d+)\u0000/g, (_, i: string) => `<code>${esc(codes[Number(i)])}</code>`);
}

/** Front matter at the very top (--- then key: value lines then ---), and the Markdown after it. */
export function frontMatter(md: string): { meta: DraftFrontMatter; body: string } {
  const m = md.replace(/^﻿/, "").match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { meta: {}, body: md };
  const meta: DraftFrontMatter = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const val = kv[2].trim().replace(/^["']|["']$/g, "").slice(0, 400);
    if (!val) continue;
    if (key === "title") meta.title = val;
    else if (key === "keyword" || key === "focus_keyword") meta.keyword = val;
    else if (key === "description" || key === "meta_description") meta.description = val;
    else if (key === "slug") meta.slug = val;
    else if (key === "meta_title" || key === "seo_title") meta.metaTitle = val;
  }
  return { meta, body: md.slice(m[0].length) };
}

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

/** Markdown (CommonMark's everyday parts, plus tables) as HTML. Everything is escaped first. */
export function markdownToHtml(md: string): string {
  const lines = md.replace(/\r/g, "").split("\n");
  const out: string[] = [];
  let paraLines: string[] = [];
  const stack: { kind: "ul" | "ol"; indent: number }[] = [];
  const flushPara = () => {
    if (paraLines.length) out.push(`<p>${mdInline(paraLines.join("\n").replace(/\n/g, " ").trim())}</p>`.replace(/ <br> /g, "<br>"));
    paraLines = [];
  };
  const closeLists = (indent = -1) => {
    while (stack.length && stack.at(-1)!.indent > indent) out.push(`</li></${stack.pop()!.kind}>`);
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s*(```|~~~)\s*([\w+-]*)/);
    if (fence) {
      flushPara();
      closeLists();
      const code: string[] = [];
      while (++i < lines.length && !lines[i].trim().startsWith(fence[1])) code.push(lines[i]);
      out.push(`<pre data-lang="${esc(fence[2])}"><code>${esc(code.join("\n"))}</code></pre>`);
      continue;
    }
    const item = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (item && !/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushPara();
      const indent = item[1].replace(/\t/g, "    ").length;
      const kind = /\d/.test(item[2]) ? "ol" : "ul";
      const n = Number.parseInt(item[2]);
      const open = `<${kind}${kind === "ol" && n > 1 ? ` start="${n}"` : ""}><li>`;
      const top = stack.at(-1);
      if (!top || indent > top.indent) {
        out.push(open);
        stack.push({ kind, indent });
      } else {
        closeLists(indent);
        if (stack.length && stack.at(-1)!.kind !== kind && stack.at(-1)!.indent === indent) {
          out.push(`</li></${stack.pop()!.kind}>${open}`);
          stack.push({ kind, indent });
        } else if (stack.length) out.push("</li><li>");
        else {
          out.push(open);
          stack.push({ kind, indent });
        }
      }
      out.push(mdInline(item[3].trim()));
      continue;
    }
    if (stack.length && line.trim() && /^\s+/.test(line) && !paraLines.length) {
      out.push(` ${mdInline(line.trim())}`);
      continue;
    }
    if (!line.trim()) {
      flushPara();
      const next = lines.slice(i + 1).find((l) => l.trim());
      if (!next || !/^\s*([-*+]|\d+[.)])\s+/.test(next)) closeLists();
      continue;
    }
    closeLists();
    const hd = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (hd) {
      flushPara();
      out.push(`<h${hd[1].length}>${mdInline(hd[2])}</h${hd[1].length}>`);
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushPara();
      out.push("<hr>");
      continue;
    }
    if (/^\s*>/.test(line)) {
      flushPara();
      const quote: string[] = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) quote.push(lines[i].replace(/^\s*>\s?/, ""));
      i--;
      out.push(`<blockquote>${markdownToHtml(quote.join("\n"))}</blockquote>`);
      continue;
    }
    if (line.includes("|") && /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[i + 1] ?? "")) {
      flushPara();
      const head = cells(line);
      const body: string[][] = [];
      for (i += 2; i < lines.length && lines[i].includes("|") && lines[i].trim(); i++) body.push(cells(lines[i]));
      i--;
      out.push(`<table><thead><tr>${head.map((c) => `<th>${mdInline(c)}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${head.map((_, k) => `<td>${mdInline(r[k] ?? "")}</td>`).join("")}</tr>`).join("")}</tbody></table>`);
      continue;
    }
    paraLines.push(line);
  }
  flushPara();
  closeLists();
  return out.join("");
}

/** Markdown, with optional front matter, as the editor's document. */
export function markdownToDoc(md: string, opts: { title?: string } = {}): Converted {
  const { meta, body } = frontMatter(md);
  const out = htmlToDoc(markdownToHtml(body), { title: meta.title || opts.title });
  return { ...out, title: (meta.title || out.title).slice(0, 300), meta };
}

// ─────────────── Word files ───────────────

type X = { tagName: string; children: ArrayLike<X>; getAttribute: (n: string) => string | null; textContent: string | null };
const kids = (e: X, tag?: string) => Array.from(e.children).filter((c) => !tag || c.tagName === tag);
const kid = (e: X, tag: string) => kids(e, tag)[0] ?? null;
/** A run property is on unless it says w:val="0", "false" or "none". */
const on = (e: X | null) => Boolean(e) && !/^(0|false|none)$/i.test(e!.getAttribute("w:val") ?? "");

function runsHtml(p: X, rels: Map<string, string>): string {
  const parts: string[] = [];
  const run = (r: X) => {
    const pr = kid(r, "w:rPr");
    let text = "";
    for (const c of kids(r)) {
      if (c.tagName === "w:t") text += esc(c.textContent ?? "");
      else if (c.tagName === "w:tab") text += " ";
      else if (c.tagName === "w:br" || c.tagName === "w:cr") text += "<br>";
    }
    if (!text) return "";
    if (pr) {
      if (on(kid(pr, "w:strike")) || on(kid(pr, "w:dstrike"))) text = `<s>${text}</s>`;
      if (on(kid(pr, "w:u"))) text = `<u>${text}</u>`;
      if (on(kid(pr, "w:i"))) text = `<em>${text}</em>`;
      if (on(kid(pr, "w:b"))) text = `<strong>${text}</strong>`;
    }
    return text;
  };
  for (const c of kids(p)) {
    if (c.tagName === "w:r") parts.push(run(c));
    else if (c.tagName === "w:hyperlink") {
      const href = cleanHref(rels.get(c.getAttribute("r:id") ?? "") ?? null);
      const inner = kids(c, "w:r").map(run).join("");
      parts.push(href ? `<a href="${esc(href)}">${inner}</a>` : inner);
    } else if (c.tagName === "w:ins" || c.tagName === "w:smartTag" || c.tagName === "w:sdt") parts.push(runsHtml(c.tagName === "w:sdt" ? (kid(c, "w:sdtContent") ?? c) : c, rels));
  }
  return parts.join("");
}

/** A Word file (.docx) as HTML: headings from the Heading and Title styles, lists, tables, bold, italic and links. */
export function docxToHtml(bytes: Uint8Array): string {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name === "word/document.xml" || f.name === "word/_rels/document.xml.rels" || f.name === "word/numbering.xml" });
  } catch {
    throw new Error("This file isn't a Word document Arrowsterr can read. Save it as .docx and try again.");
  }
  const xml = files["word/document.xml"];
  if (!xml) throw new Error("This file isn't a Word document Arrowsterr can read. Save it as .docx and try again.");
  const dec = new TextDecoder();
  const parser = new DOMParser();
  const rels = new Map<string, string>();
  if (files["word/_rels/document.xml.rels"]) {
    const r = parser.parseFromString(dec.decode(files["word/_rels/document.xml.rels"]), "text/xml");
    for (const rel of Array.from(r.getElementsByTagName("Relationship")) as unknown as X[]) rels.set(rel.getAttribute("Id") ?? "", rel.getAttribute("Target") ?? "");
  }
  // Numbered lists: the numbering definitions say which list ids count (decimal) and which are bullets.
  const decimal = new Set<string>();
  if (files["word/numbering.xml"]) {
    const n = parser.parseFromString(dec.decode(files["word/numbering.xml"]), "text/xml");
    const abstractDecimal = new Set<string>();
    for (const a of Array.from(n.getElementsByTagName("w:abstractNum")) as unknown as X[]) {
      const lvl = kids(a, "w:lvl").find((l) => l.getAttribute("w:ilvl") === "0");
      const fmt = lvl ? kid(lvl, "w:numFmt")?.getAttribute("w:val") : null;
      if (fmt && fmt !== "bullet" && fmt !== "none") abstractDecimal.add(a.getAttribute("w:abstractNumId") ?? "");
    }
    for (const num of Array.from(n.getElementsByTagName("w:num")) as unknown as X[]) if (abstractDecimal.has(kid(num, "w:abstractNumId")?.getAttribute("w:val") ?? "")) decimal.add(num.getAttribute("w:numId") ?? "");
  }
  const doc = parser.parseFromString(dec.decode(xml), "text/xml");
  const body = doc.getElementsByTagName("w:body")[0] as unknown as X | undefined;
  if (!body) return "";
  const out: string[] = [];
  let list: "ul" | "ol" | null = null;
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  const para = (p: X) => {
    const pr = kid(p, "w:pPr");
    const style = (pr && kid(pr, "w:pStyle")?.getAttribute("w:val")) || "";
    const numPr = pr ? kid(pr, "w:numPr") : null;
    const html = runsHtml(p, rels).trim();
    const level = /^title$/i.test(style) ? 1 : Number(style.match(/^heading\s?([1-6])$/i)?.[1] ?? 0);
    if (numPr || /^list/i.test(style)) {
      if (!html) return;
      const kind = decimal.has(kid(numPr ?? p, "w:numId")?.getAttribute("w:val") ?? "") || /number/i.test(style) ? "ol" : "ul";
      if (list !== kind) {
        closeList();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${html}</li>`);
      return;
    }
    closeList();
    if (!html) return;
    out.push(level ? `<h${level}>${html}</h${level}>` : /^quote$/i.test(style) ? `<blockquote><p>${html}</p></blockquote>` : `<p>${html}</p>`);
  };
  for (const c of kids(body)) {
    if (c.tagName === "w:p") para(c);
    else if (c.tagName === "w:tbl") {
      closeList();
      const rows = kids(c, "w:tr").map((tr) => `<tr>${kids(tr, "w:tc").map((tc) => `<td>${kids(tc, "w:p").map((p) => runsHtml(p, rels).trim()).filter(Boolean).join("<br>")}</td>`).join("")}</tr>`);
      if (rows.length) out.push(`<table>${rows.join("")}</table>`);
    } else if (c.tagName === "w:sdt") for (const p of kids(kid(c, "w:sdtContent") ?? c, "w:p")) para(p);
  }
  closeList();
  return out.join("");
}

/** A Word file as the editor's document. */
export function docxToDoc(bytes: Uint8Array, opts: { title?: string } = {}): Converted {
  return htmlToDoc(docxToHtml(bytes), opts);
}

/** A file someone uploaded, by its name: .md or .markdown, .html or .htm, .docx, or .txt. */
export function fileToDoc(name: string, bytes: Uint8Array): Converted {
  const ext = name.toLowerCase().match(/\.([a-z]+)$/)?.[1] ?? "";
  const base = name.replace(/\.[a-z]+$/i, "").replace(/[_-]+/g, " ").trim();
  if (ext === "docx") return docxToDoc(bytes, { title: base });
  const text = new TextDecoder().decode(bytes);
  if (ext === "html" || ext === "htm") return htmlToDoc(text, { title: base });
  if (ext === "md" || ext === "markdown" || ext === "txt") return markdownToDoc(text, { title: base });
  throw new Error("Upload a .docx, .md, .html or .txt file.");
}

/** The id in a Google Docs link (docs.google.com/document/d/ID/...), or a bare id. */
export function googleDocId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([\w-]{20,})/) ?? s.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]{20,})/);
  if (m) return m[1];
  return /^[\w-]{25,}$/.test(s) ? s : null;
}

/** The id in a Google Drive folder link (drive.google.com/drive/folders/ID), or a bare id. */
export function driveFolderId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]{10,})/);
  if (m) return m[1];
  return /^[\w-]{10,}$/.test(s) ? s : null;
}
