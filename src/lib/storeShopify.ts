import "server-only";

// Reading and fixing products and collections in a Shopify store, through the Admin API (cmsTokens.ts SHOPIFY_API).
// Each write sends only the parts it changes, so a price or stock change made meanwhile is never overwritten.

import { shopifyGql } from "./cmsTokens";
import type { Store, StoreItem, StoreKind } from "./storeEdit";

type Config = Record<string, string>;
type Errors = { userErrors?: { message: string }[] };

const PRODUCT = `query Product($id: ID!) {
  product(id: $id) {
    id title handle status descriptionHtml productType vendor tags onlineStoreUrl
    seo { title description }
    options { name optionValues { name } }
    metafields(first: 30) { nodes { namespace key value } }
    media(first: 50) { nodes { id alt mediaContentType preview { image { url } } } }
    variants(first: 100) { nodes { id title barcode sku price availableForSale } }
  }
}`;
const COLLECTION = `query Collection($id: ID!) {
  collection(id: $id) {
    id title handle descriptionHtml
    seo { title description }
    productsCount { count }
    products(first: 20) { nodes { title } }
  }
}`;
const COLLECTIONS = `query Collections {
  shop { primaryDomain { url } }
  collections(first: 100) { nodes { id title handle descriptionHtml seo { description } productsCount { count } } }
}`;
const BY_HANDLE = `query ByHandle($handle: String!) { productByIdentifier(identifier: { handle: $handle }) { id } }`;
const SCOPES = `query Scopes { currentAppInstallation { accessScopes { handle } } }`;
const SAVE_PRODUCT = `mutation SaveProduct($product: ProductUpdateInput!) { productUpdate(product: $product) { product { descriptionHtml } userErrors { message } } }`;
const SAVE_COLLECTION = `mutation SaveCollection($collection: CollectionUpdateInput!) { collectionUpdate(collection: $collection) { collection { descriptionHtml } userErrors { message } } }`;
const SAVE_BARCODES = `mutation SaveBarcodes($id: ID!, $variants: [ProductVariantsBulkInput!]!) { productVariantsBulkUpdate(productId: $id, variants: $variants) { userErrors { message } } }`;
const SAVE_PICTURES = `mutation SavePictures($files: [FileUpdateInput!]!) { fileUpdate(files: $files) { userErrors { message } } }`;

type Seo = { title: string | null; description: string | null };
type ProductNode = {
  id: string;
  title: string;
  handle: string;
  status: string;
  descriptionHtml: string;
  productType: string;
  vendor: string;
  tags: string[];
  onlineStoreUrl: string | null;
  seo: Seo;
  options: { name: string; optionValues: { name: string }[] }[];
  metafields: { nodes: { namespace: string; key: string; value: string }[] };
  media: { nodes: { id: string; alt: string | null; mediaContentType: string; preview: { image: { url: string } | null } | null }[] };
  variants: { nodes: { id: string; title: string; barcode: string | null; sku: string | null; price: string; availableForSale: boolean }[] };
};
type CollectionNode = { id: string; title: string; handle: string; descriptionHtml: string; seo: Seo; productsCount: { count: number } | null; products: { nodes: { title: string }[] } };

/** A Shopify id as the API wants it: the catalog keeps only the number. */
export const storeGid = (kind: StoreKind, id: string) => (id.startsWith("gid://") ? id : `gid://shopify/${kind === "product" ? "Product" : "Collection"}/${id}`);
const seoOf = (x: Seo) => ({ title: x.title ?? "", description: x.description ?? "" });

/** Throws with Shopify's own words when it turned a change down. */
function saved<T extends Errors>(out: T): T {
  if (out.userErrors?.length) throw new Error(out.userErrors.map((e) => e.message).join(" "));
  return out;
}

/** What the store has allowed Arrowsterr to do, from Shopify itself. */
export async function shopifyScopes(c: Config): Promise<string[]> {
  const d = await shopifyGql<{ currentAppInstallation: { accessScopes: { handle: string }[] } }>(c, SCOPES);
  return d.currentAppInstallation.accessScopes.map((x) => x.handle);
}

/** The product with this address on the store, or null. */
export async function shopifyByUrl(c: Config, url: string): Promise<string | null> {
  // The handle: matches "trail-shoe" in "/collections/all/products/trail-shoe?variant=1", rejects "/pages/about".
  const handle = url.match(/\/products\/([^/?#]+)/)?.[1];
  if (!handle) return null;
  const d = await shopifyGql<{ productByIdentifier: { id: string } | null }>(c, BY_HANDLE, { handle: decodeURIComponent(handle) });
  return d.productByIdentifier?.id ?? null;
}

export async function shopifyCollections(c: Config) {
  const d = await shopifyGql<{ shop: { primaryDomain: { url: string } }; collections: { nodes: Omit<CollectionNode, "products">[] } }>(c, COLLECTIONS);
  const origin = d.shop.primaryDomain.url.replace(/\/$/, "");
  return d.collections.nodes.map((n) => ({ id: n.id, title: n.title, url: `${origin}/collections/${n.handle}`, html: n.descriptionHtml, seoDescription: n.seo.description ?? "", products: n.productsCount?.count ?? 0 }));
}

export function shopifyStore(c: Config): Store {
  const readProduct = async (id: string): Promise<StoreItem> => {
    const { product: p } = await shopifyGql<{ product: ProductNode | null }>(c, PRODUCT, { id });
    if (!p) throw new Error("That product isn't in the store anymore.");
    return {
      kind: "product",
      id: p.id,
      title: p.title,
      url: p.onlineStoreUrl,
      html: p.descriptionHtml,
      seo: seoOf(p.seo),
      type: p.productType,
      images: p.media.nodes.filter((m) => m.mediaContentType === "IMAGE").map((m) => ({ id: m.id, src: m.preview?.image?.url ?? "", alt: m.alt ?? "" })),
      variants: p.variants.nodes.map((v) => ({ id: v.id, title: v.title, barcode: v.barcode ?? "" })),
      about: {
        status: p.status.toLowerCase(),
        vendor: p.vendor,
        tags: p.tags,
        options: p.options.map((o) => ({ name: o.name, values: o.optionValues.map((v) => v.name) })),
        details: p.metafields.nodes.map((m) => ({ name: `${m.namespace}.${m.key}`, value: m.value.slice(0, 500) })),
        prices: p.variants.nodes.slice(0, 20).map((v) => ({ variant: v.title, price: v.price, sku: v.sku, in_stock: v.availableForSale })),
      },
    };
  };
  const readCollection = async (id: string): Promise<StoreItem> => {
    const { collection: x } = await shopifyGql<{ collection: CollectionNode | null }>(c, COLLECTION, { id });
    if (!x) throw new Error("That collection isn't in the store anymore.");
    return { kind: "collection", id: x.id, title: x.title, url: null, html: x.descriptionHtml, seo: seoOf(x.seo), type: "", images: [], variants: [], about: { products: x.productsCount?.count ?? 0, first_products: x.products.nodes.map((n) => n.title) } };
  };
  return {
    fields: { product: ["description", "faq", "meta", "type", "barcode", "alt"], collection: ["description", "meta"] },
    read: (kind, id) => (kind === "product" ? readProduct(storeGid(kind, id)) : readCollection(storeGid(kind, id))),
    async write(kind, id, p) {
      if (p.alts) saved((await shopifyGql<{ fileUpdate: Errors }>(c, SAVE_PICTURES, { files: p.alts.map((a) => ({ id: a.id, alt: a.alt })) })).fileUpdate);
      if (p.barcodes) saved((await shopifyGql<{ productVariantsBulkUpdate: Errors }>(c, SAVE_BARCODES, { id, variants: p.barcodes.map((b) => ({ id: b.id, barcode: b.barcode || null })) })).productVariantsBulkUpdate);
      const input = { id, ...(p.html !== undefined ? { descriptionHtml: p.html } : {}), ...(p.seo ? { seo: p.seo } : {}), ...(p.type !== undefined ? { productType: p.type } : {}) };
      if (Object.keys(input).length === 1) return null;
      const html =
        kind === "product"
          ? saved((await shopifyGql<{ productUpdate: Errors & { product: { descriptionHtml: string } | null } }>(c, SAVE_PRODUCT, { product: input })).productUpdate).product?.descriptionHtml
          : saved((await shopifyGql<{ collectionUpdate: Errors & { collection: { descriptionHtml: string } | null } }>(c, SAVE_COLLECTION, { collection: input })).collectionUpdate).collection?.descriptionHtml;
      return p.html === undefined ? null : (html ?? p.html);
    },
  };
}
