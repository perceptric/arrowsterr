// The words of a web page, without its menus, footers and scripts. Pure, so tests can cover it. Server only in practice (cheerio).
import * as cheerio from "cheerio";

/** The page's main writing: the article or main element when there is one, else the body. At most max characters. */
export function pageText(html: string, max = 6000): { title: string; text: string; words: number } {
  const $ = cheerio.load(html.slice(0, 3_000_000));
  const title = $("title").first().text().replace(/\s+/g, " ").trim().slice(0, 160);
  $("script, style, noscript, svg, iframe, template, nav, header, footer, aside, form, button, [role=navigation], [aria-hidden=true]").remove();
  const root = $("article").first().length ? $("article").first() : $("main").first().length ? $("main").first() : $("body");
  // Block elements end a line, so sentences from different paragraphs don't run together.
  root.find("p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, br, div").each((_, el) => {
    $(el).append("\n");
  });
  const text = root
    .text()
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter((l) => l.split(" ").length >= 4) // menus and labels are short; writing isn't
    .join("\n");
  return { title, text: text.slice(0, max), words: text.split(/\s+/).filter(Boolean).length };
}

export type PageBlock = { type: "p" | "li"; text: string };
export type PageOutline = { title: string; description: string; h1: string; intro: PageBlock[]; sections: { heading: string; level: 2 | 3; blocks: PageBlock[] }[] };

/**
 * A live page as an outline, for a refresh: its title, meta description, H1, the writing before the first heading,
 * and each H2 or H3 with its paragraphs and list items. Menus, footers and scripts are left out as in pageText.
 */
export function pageOutline(html: string): PageOutline {
  const $ = cheerio.load(html.slice(0, 3_000_000));
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  const title = clean($("title").first().text()).slice(0, 200);
  const description = clean($('meta[name="description"]').attr("content") ?? "").slice(0, 400);
  $("script, style, noscript, svg, iframe, template, nav, header, footer, aside, form, button, [role=navigation], [aria-hidden=true]").remove();
  const root = $("article").first().length ? $("article").first() : $("main").first().length ? $("main").first() : $("body");
  const h1 = clean(root.find("h1").first().text() || $("h1").first().text()).slice(0, 200);
  const out: PageOutline = { title, description, h1, intro: [], sections: [] };
  root.find("h2, h3, p, li").each((_, el) => {
    const tag = (el as { tagName?: string }).tagName?.toLowerCase();
    // A list item inside another list item, or a paragraph inside a list item, is already in its parent's text.
    if (tag !== "h2" && tag !== "h3" && $(el).parents("li").length) return;
    const text = clean($(el).text());
    if (!text) return;
    if (tag === "h2" || tag === "h3") out.sections.push({ heading: text.slice(0, 200), level: tag === "h2" ? 2 : 3, blocks: [] });
    else if (text.split(" ").length >= 4 || tag === "li") (out.sections.at(-1)?.blocks ?? out.intro).push({ type: tag === "li" ? "li" : "p", text: text.slice(0, 2000) });
  });
  return out;
}

// Parts of a page that aren't the article: matches "Related articles", "About the author" and "Table of contents".
const ASIDE = /^(related|recommended|you (may|might) (also )?(like|enjoy)|about the author|table of contents|in this article|recent posts|latest posts|share( this)?|leave a (reply|comment)|comments|subscribe|get started|frequently asked questions? about)\b/i;
// A button in the middle of a post: matches "Try monday.com", "Get started" and "Send this article to someone who'd like it.".
const PRESS = /^(send this article|try|get started|start (a )?free|sign up|learn more|read more|book a|contact us|subscribe|click here|download|share|free trial|talk to)\b/i;
const PRESS_WORDS = 8;

/**
 * An article as a sample to write like: its paragraphs, headings and lists as light Markdown, with who wrote it. Menus,
 * buttons, bylines and related posts are left out, so what's left is the author's writing.
 */
export function articleSample(html: string, max: number): { title: string; author: string; text: string; words: number } {
  const $ = cheerio.load(html.slice(0, 3_000_000));
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  const title = clean($("h1").first().text() || $('meta[property="og:title"]').attr("content") || $("title").first().text()).slice(0, 200);
  // JSON-LD names the author as a Person: {"@type":"Person",…"name":"Laura Binder"}.
  const person = $('script[type="application/ld+json"]').text().match(/"@type":\s*"Person"[^{}]*?"name":\s*"([^"\\]{2,60})"/)?.[1];
  const author = clean($('meta[name="author"]').attr("content") || person || "").slice(0, 60);
  $("script, style, noscript, svg, iframe, template, nav, header, footer, aside, form, button, figcaption, [role=navigation], [aria-hidden=true]").remove();
  // The box with the most paragraph text: themes put cards and related posts in their own <article> tags.
  const size = (el: Parameters<typeof $>[0]) => $(el).find("p").text().length;
  const boxes = $("article, main, [class*=post-content], [class*=entry-content], [class*=theme-post-content]").toArray().sort((a, b) => size(b) - size(a));
  const root = boxes.length ? $(boxes[0]) : $("body");
  const out: string[] = [];
  let skip = 0; // the level of a heading whose part is left out
  root.find("h2, h3, h4, p, li, blockquote").each((_, el) => {
    const tag = (el as { tagName?: string }).tagName?.toLowerCase() ?? "";
    if ($(el).parents("li, blockquote").length) return;
    const text = clean($(el).text());
    if (!text) return;
    if (/^h\d$/.test(tag)) {
      const level = Number(tag[1]);
      if (skip && level > skip) return;
      skip = ASIDE.test(text) ? level : 0;
      if (!skip) out.push(`${"#".repeat(level)} ${text}`);
      return;
    }
    if (skip) return;
    const n = text.split(" ").length;
    // A link on its own is a button or a table of contents, never the author talking.
    if (n <= PRESS_WORDS && PRESS.test(text)) return;
    if (tag === "li" ? clean($(el).find("a").text()) === text : n < 4) return;
    const line = tag === "li" ? `- ${text}` : text;
    if (!out.includes(line)) out.push(line);
  });
  // A heading with nothing under it says nothing about how the author writes.
  const kept = out.filter((l, i) => !l.startsWith("#") || (out[i + 1] !== undefined && (!out[i + 1].startsWith("#") || out[i + 1].indexOf(" ") > l.indexOf(" "))));
  const all = kept.reduce((t, l) => (t ? `${t}${l.startsWith("- ") && t.slice(t.lastIndexOf("\n") + 1).startsWith("- ") ? "\n" : "\n\n"}${l}` : l), "");
  const text = all.length > max ? all.slice(0, max).replace(/\n[^\n]*$/, "") : all;
  return { title, author, text, words: text.split(/\s+/).filter(Boolean).length };
}
