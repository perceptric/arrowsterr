// Fixing products and collections in a store (docs/store-skills-plan.md, section 6). Pure, no network: the store itself
// (storeShopify.ts, storeWoo.ts) is passed in, so tests run the same apply and undo against a fake one.

import { faqHtml, faqsIn } from "./htmlEdit.ts";
import { gtin14 } from "./shopCatalog.ts";

export type StoreKind = "product" | "collection";
/** The parts Zippie may change. Price, stock, handle, status and options have no field here, so nothing can write them. */
export type StoreField = "description" | "faq" | "meta" | "type" | "barcode" | "alt";
export const FIELD_LABEL: Record<StoreField, string> = { description: "Description", faq: "FAQ", meta: "SEO title and description", type: "Product type", barcode: "Barcodes", alt: "Picture descriptions" };

export type StoreItem = {
  kind: StoreKind;
  id: string;
  title: string;
  url: string | null;
  html: string;
  /** Null when the store keeps none we can read. */
  seo: { title: string; description: string } | null;
  type: string;
  images: { id: string; src: string; alt: string }[];
  variants: { id: string; title: string; barcode: string }[];
  /** Everything else worth knowing before writing, as the store gives it. Never written back. */
  about?: Record<string, unknown>;
};
export type StorePatch = { html?: string; seo?: { title: string; description: string }; type?: string; barcodes?: { id: string; barcode: string }[]; alts?: { id: string; alt: string }[] };
export type Store = {
  /** What this kind of store lets Zippie change. */
  fields: Record<StoreKind, StoreField[]>;
  read: (kind: StoreKind, id: string) => Promise<StoreItem>;
  /** Write only these parts. Returns the description as the store saved it, when it was written. */
  write: (kind: StoreKind, id: string, patch: StorePatch) => Promise<string | null>;
};

type Json = Record<string, unknown>;
type Pick = { id: string };
const idsOf = (list: unknown) => ((list as Pick[] | undefined) ?? []).map((x) => x.id);

/** One field's value on the item now. For pictures and barcodes, only the ones the change is about. */
export function valueOf(item: StoreItem, field: StoreField, change: Json): Json {
  if (field === "description" || field === "faq") return { html: item.html };
  if (field === "meta") return { title: item.seo?.title ?? "", description: item.seo?.description ?? "" };
  if (field === "type") return { type: item.type };
  if (field === "barcode") {
    const ids = idsOf(change.variants);
    return { variants: item.variants.filter((v) => ids.includes(v.id)).map((v) => ({ id: v.id, title: v.title, barcode: v.barcode })) };
  }
  const ids = idsOf(change.images);
  return { images: item.images.filter((i) => ids.includes(i.id)).map((i) => ({ id: i.id, src: i.src, alt: i.alt })) };
}

/** What a value looks like for comparing: only what a person could have edited, in a fixed order. */
function key(field: StoreField, v: Json): string {
  if (field === "barcode") return JSON.stringify(((v.variants as { id: string; barcode: string }[]) ?? []).map((x) => [x.id, x.barcode]).sort());
  if (field === "alt") return JSON.stringify(((v.images as { id: string; alt: string }[]) ?? []).map((x) => [x.id, x.alt]).sort());
  if (field === "meta") return JSON.stringify([v.title, v.description]);
  return String(field === "type" ? v.type : v.html).trim();
}
export const same = (field: StoreField, a: Json, b: Json) => key(field, a) === key(field, b);

function patchOf(field: StoreField, v: Json): StorePatch {
  if (field === "description" || field === "faq") return { html: String(v.html ?? "") };
  if (field === "meta") return { seo: { title: String(v.title ?? ""), description: String(v.description ?? "") } };
  if (field === "type") return { type: String(v.type ?? "") };
  if (field === "barcode") return { barcodes: (v.variants as { id: string; barcode: string }[]).map((x) => ({ id: x.id, barcode: x.barcode })) };
  return { alts: (v.images as { id: string; alt: string }[]).map((x) => ({ id: x.id, alt: x.alt })) };
}

export const hasFaq = (html: string) => faqsIn(html).length >= 2 || /frequently asked questions/i.test(html);

export type StoreChange = { target_type: StoreKind; target_id: string; field: StoreField; before: Json | null; after: Json };

/** Make one approved change. Throws when the person edited that part since Zippie read it. Returns what to keep for undo. */
export async function applyChange(store: Store, c: StoreChange): Promise<{ before: Json; after: Json }> {
  const item = await store.read(c.target_type, c.target_id);
  const now = valueOf(item, c.field, c.after);
  if (c.field === "faq") {
    // The rest of the description may have changed: the FAQ goes after whatever is there.
    if (hasFaq(item.html)) throw new Error("It already has an FAQ.");
  } else if (!same(c.field, now, c.before ?? {})) throw new Error("Someone changed this after Zippie read it, so it was left as it is. Ask Zippie to prepare it again.");
  const next = c.field === "faq" ? { html: `${item.html.replace(/\s+$/, "")}${faqHtml("shopify", (c.after.items as { q: string; a: string }[]) ?? [])}` } : c.after;
  const saved = await store.write(c.target_type, c.target_id, patchOf(c.field, next));
  // A store can tidy the HTML it saves, so undo compares with what it kept.
  return { before: now, after: { ...c.after, written: saved === null ? next : { html: saved } } };
}

/** Put one change back, unless someone edited that part since. */
export async function undoChange(store: Store, c: StoreChange): Promise<void> {
  const item = await store.read(c.target_type, c.target_id);
  if (!same(c.field, valueOf(item, c.field, c.after), (c.after.written as Json) ?? {})) throw new Error("Someone edited this after Zippie changed it, so it was left as it is.");
  await store.write(c.target_type, c.target_id, patchOf(c.field, c.before ?? {}));
}

// ─────────────── Checking what Zippie wrote ───────────────

const PLAIN = new Set(["p", "br", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "strong", "b", "em", "i", "u", "a", "table", "thead", "tbody", "tr", "th", "td", "blockquote", "hr", "div", "span"]);
const TAG = /<\/?([a-z][a-z0-9-]*)\b([^>]*)>/gi;
// Only a link's address and title. Matches ' href="https://x.com" title="Y"', rejects ' onclick="x"' and ' href="javascript:x"'.
const LINK_ATTRS = /^(?:\s+(?:href="(?:https?:\/\/|\/|#|mailto:)[^"<>]*"|title="[^"<>]*"))*\s*\/?$/i;
const MEDIA = /<(?:img|iframe|video|source|object|embed)\b[^>]*\s(?:src|data)=["']([^"']+)["']/gi;

/**
 * Why a new description can't go on the store, or null when it's fine. New HTML is plain text, lists, tables and links.
 * Anything richer has to be in the old description already, word for word, and none of its pictures or videos may go.
 */
export function htmlProblem(next: string, old: string): string | null {
  let rest = next;
  for (const m of old.matchAll(/<(script|style|iframe|video|object)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi)) rest = rest.replace(m[0], () => "");
  let bad = "";
  rest = rest.replace(TAG, (tag: string, name: string, attrs: string) => {
    const risky = /^(script|style|iframe|object|embed)$/i.test(name);
    const ok = (!risky && old.includes(tag)) || (PLAIN.has(name.toLowerCase()) && (name.toLowerCase() === "a" ? LINK_ATTRS.test(attrs) : /^\s*\/?$/.test(attrs)));
    if (!ok) bad ||= name.toLowerCase();
    return "";
  });
  if (!bad && /<[a-z/!?]/i.test(rest)) bad = "unfinished";
  if (bad) return `Write the description with paragraphs, headings, lists, tables and links only. The ${bad} tag isn't in the current description, so it can't be added.`;
  const gone = [...old.matchAll(MEDIA)].map((m) => m[1]).filter((src) => !next.includes(src));
  if (gone.length) return `Keep the pictures and videos that are in the description now, with the same tags: ${gone.slice(0, 5).join(", ")}.`;
  return null;
}

/** HTML as lines a person can read, with each link's address beside its words. */
export function linesOf(html: string): string[] {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi, " ")
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<(?:br|\/p|\/h[1-6]|\/li|\/tr|\/div|\/ul|\/ol)\b[^>]*>/gi, "\n")
    .replace(/<\/?(?:a|b|strong|em|i|u|span|sup|sub)\b[^>]*>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

export type Edits = {
  description_html?: unknown;
  faq?: unknown;
  seo_title?: unknown;
  seo_description?: unknown;
  product_type?: unknown;
  barcodes?: unknown;
  pictures?: unknown;
};
export type Proposed = { field: StoreField; before: Json; after: Json; note: string };

const text = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const rows = (v: unknown) => (Array.isArray(v) ? (v as Json[]).filter((x) => x && typeof x === "object") : []);
const s = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What Zippie wrote, checked against the item as it is now: one change per part. Throws a line Zippie can act on. */
export function changesFrom(item: StoreItem, edits: Edits, allowed: StoreField[]): Proposed[] {
  const out: Proposed[] = [];
  const add = (field: StoreField, after: Json, note: string) => {
    if (!allowed.includes(field)) throw new Error(`${FIELD_LABEL[field]} can't be changed on this ${item.kind} from here. Leave it out, and give the person the text to paste.`);
    const before = valueOf(item, field, after);
    if (field === "faq" || !same(field, before, after)) out.push({ field, before, after, note });
  };
  const html = text(edits.description_html, 60_000);
  if (html) {
    const problem = htmlProblem(html, item.html);
    if (problem) throw new Error(problem);
    add("description", { html }, "");
  }
  const seoTitle = text(edits.seo_title, 200);
  const seoDescription = text(edits.seo_description, 500);
  if (seoTitle || seoDescription) add("meta", { title: seoTitle || item.seo?.title || "", description: seoDescription || item.seo?.description || "" }, "");
  const type = text(edits.product_type, 120);
  if (type) add("type", { type }, "");
  const codes = rows(edits.barcodes).map((b) => ({ id: text(b.variant_id, 200), barcode: text(b.barcode, 20).replace(/[\s-]/g, "") }));
  if (codes.length) {
    const variants = codes.map((b) => {
      const v = item.variants.find((x) => x.id === b.id);
      if (!v) throw new Error(`No variant has the id ${b.id}. read_product lists them.`);
      if (v.barcode) throw new Error(`${v.title} already has a barcode. Only missing ones can be added.`);
      if (!gtin14(b.barcode)) throw new Error(`${b.barcode} isn't a real barcode: its last digit doesn't add up. Ask the person to check it.`);
      return { id: v.id, title: v.title, barcode: b.barcode };
    });
    add("barcode", { variants }, s(variants.length, "barcode"));
  }
  const pictures = rows(edits.pictures).map((p) => ({ id: text(p.id, 200), alt: text(p.alt, 500) }));
  if (pictures.length) {
    const images = pictures.map((p) => {
      const i = item.images.find((x) => x.id === p.id);
      if (!i) throw new Error(`No picture has the id ${p.id}. read_product lists them.`);
      if (!p.alt) throw new Error("Give each picture its words.");
      return { id: i.id, src: i.src, alt: p.alt };
    });
    add("alt", { images }, s(images.length, "picture"));
  }
  // Last, so it's added after the new description, and undo takes it off first.
  const faq = rows(edits.faq).map((f) => ({ q: text(f.question, 300), a: text(f.answer, 2000) })).filter((f) => f.q && f.a).slice(0, 10);
  if (faq.length) {
    if (hasFaq(html || item.html)) throw new Error("It already has an FAQ. Change it inside description_html instead.");
    add("faq", { items: faq }, s(faq.length, "question"));
  }
  return out;
}
