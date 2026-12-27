// The structured data (JSON-LD) every article gets when it's published: what it is, who publishes it, and its FAQ. It
// tells Google and the AI answers what the page says. Pure, so the Publish step shows the same one the server sends.

import { textOf } from "./htmlEdit.ts";
import { buildSchema, type Faq } from "./schemaGen.ts";

export type SchemaBrand = { name: string; domain: string; logo: string };
export type ArticleFacts = {
  title: string;
  description?: string;
  image?: string;
  html: string;
  /** The page's address, once it has one. */
  url?: string | null;
  brand: SchemaBrand;
  /** When this version goes live. Null for a draft, which has no date yet. */
  at: string | null;
  /** For an update to a live page, the schema it has now (null when there's none): it keeps the day it was first published. */
  was?: string | null;
};

const DAY = 10; // "2027-01-04"
const FAQ_HEADING = /^(faqs?|frequently asked questions|common questions)\b/i;
/** Each heading of the article, with everything up to the next one. */
const PARTS = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>([\s\S]*?)(?=<h[1-6]\b|$)/gi;

/** Text without the space a closing tag leaves before a full stop or a comma. */
const words = (html: string) => textOf(html).replace(/ ([.,;:!?)])/g, "$1");

/** The questions and answers under the article's FAQ heading. */
export function faqsIn(html: string): Faq[] {
  const faqs: Faq[] = [];
  let level = 0; // of the FAQ heading, while inside its section
  for (const [, h, heading, body] of html.matchAll(PARTS)) {
    const at = Number(h);
    if (!level || at <= level) level = FAQ_HEADING.test(textOf(heading)) ? at : 0;
    else faqs.push({ q: words(heading), a: words(body) });
  }
  return faqs.filter((f) => f.q && f.a);
}

const webAddress = (s: string | null | undefined) => (s && /^https?:\/\//.test(s) ? s : "");

function firstDay(schema: string | null | undefined): string {
  try {
    const graph = (JSON.parse(schema ?? "") as { "@graph"?: { datePublished?: string }[] })["@graph"] ?? [];
    return graph.find((x) => x.datePublished)?.datePublished ?? "";
  } catch {
    return ""; // none yet, or one somebody wrote by hand
  }
}

/** An article's JSON-LD: a blog post by its brand, and a FAQ page when the article has a FAQ. */
export function articleSchema(a: ArticleFacts): string {
  const update = a.was !== undefined;
  const day = (a.at ?? "").slice(0, DAY);
  const home = a.brand.domain ? `https://${a.brand.domain}` : "";
  const post = buildSchema("Article", {
    subtype: "BlogPosting",
    headline: a.title,
    description: a.description,
    url: webAddress(a.url),
    image: webAddress(a.image),
    datePublished: update ? firstDay(a.was) : day,
    dateModified: day,
    publisherName: a.brand.name,
    publisherLogo: webAddress(a.brand.logo),
  });
  const author = a.brand.name ? { author: { "@type": "Organization", name: a.brand.name, ...(home ? { url: home } : {}) } } : {};
  const faqs = faqsIn(a.html);
  const graph = [{ ...post, ...author }, ...(faqs.length ? [buildSchema("FAQPage", { faqs })] : [])].map((node) => ({ ...node, "@context": undefined }));
  // It goes inside a script tag, which a "</script>" in an answer would close.
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }, null, 2).replace(/</g, "\\u003c");
}
