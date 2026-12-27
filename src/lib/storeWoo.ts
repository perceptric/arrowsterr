import "server-only";

// Reading and fixing products in a WooCommerce store, through the WordPress site already connected in Publishing sites
// (its application password works for WooCommerce's own API too). Descriptions, FAQs and picture descriptions only.

import { base, call, wpAuth } from "./cmsEdit";
import type { WooProduct } from "./shopCatalog";
import type { Store } from "./storeEdit";

type Config = Record<string, string>;
type Full = WooProduct & { status?: string; attributes?: { name: string; options?: string[] }[]; tags?: { name: string }[] };

async function woo<T>(c: Config, path: string, json?: unknown): Promise<T> {
  try {
    const { data } = await call(`${base(c.siteUrl)}/wp-json/${path}`, { headers: wpAuth(c), ...(json ? { method: "POST", json } : {}) });
    return data as T;
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    if (/^404: No route/i.test(why)) throw Object.assign(new Error("This WordPress site doesn't have WooCommerce on it."), { final: true });
    if (/^40[13]:/.test(why)) throw Object.assign(new Error("The WordPress user Arrowsterr signs in with can't open products. It needs to be a Shop manager or an Administrator. Connect the site again with one."), { final: true });
    throw e;
  }
}

export const wooList = (c: Config, page: number, perPage = 100) => woo<WooProduct[]>(c, `wc/v3/products?context=edit&status=publish&orderby=id&order=asc&per_page=${perPage}&page=${page}`);

/** The store's currency. Only a manager can read it, so without one prices have no currency. */
export const wooCurrency = (c: Config) => woo<{ value?: string }>(c, "wc/v3/settings/general/woocommerce_currency").then((r) => r.value ?? null, () => null);

export async function wooByUrl(c: Config, url: string): Promise<string | null> {
  const slug = url.replace(/[?#].*$/, "").split("/").filter(Boolean).pop() ?? "";
  const hits = await woo<WooProduct[]>(c, `wc/v3/products?slug=${encodeURIComponent(slug)}`);
  return hits[0] ? String(hits[0].id) : null;
}

export function wooStore(c: Config): Store {
  return {
    fields: { product: ["description", "faq", "alt"], collection: [] },
    async read(_kind, id) {
      const p = await woo<Full>(c, `wc/v3/products/${encodeURIComponent(id)}?context=edit`);
      return {
        kind: "product",
        id: String(p.id),
        title: p.name,
        url: p.permalink ?? null,
        html: p.description ?? "",
        seo: null,
        type: p.categories?.[0]?.name ?? "",
        images: (p.images ?? []).map((i) => ({ id: String(i.id), src: i.src, alt: i.alt ?? "" })),
        variants: [],
        about: { status: p.status, short_description: p.short_description, price: p.price, stock: p.stock_status, options: (p.attributes ?? []).map((a) => ({ name: a.name, values: a.options })), tags: (p.tags ?? []).map((t) => t.name) },
      };
    },
    async write(_kind, id, p) {
      // Through the media library: sending a product's images list would replace every picture on it.
      for (const a of p.alts ?? []) await woo(c, `wp/v2/media/${encodeURIComponent(a.id)}`, { alt_text: a.alt });
      if (p.html === undefined) return null;
      return (await woo<WooProduct>(c, `wc/v3/products/${encodeURIComponent(id)}`, { description: p.html })).description ?? p.html;
    },
  };
}
