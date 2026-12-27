import "server-only";
// Zippie's tools for stores (docs/store-skills-plan.md): finding what to fix, reading a product, preparing its fix,
// what came of it, and the two cards that ask the person something (a question, or a permission).

import { faqsIn, textOf } from "./htmlEdit";
import { report } from "./errorsServer";
import { requireWriter, take } from "./entitlements";
import { shopDomain } from "./cmsOauth";
import { oauthReady } from "./cmsTokens";
import { accessToken, runReports, stateReady, type ReportRow } from "./google";
import { AI_HOSTS } from "./googleReports";
import { aiSourceOf } from "./aiSources";
import { ToolError } from "./mcp/protocol";
import type { FeedHealth } from "./merchantHealth";
import { TASK_COST } from "./plans";
import { STORE } from "./plays";
import { safeFetch } from "./safeFetch";
import { googleFor } from "./seoAnalyticsServer";
import type { DailyRow } from "./shopNumbers";
import { rowsBetween } from "./shopReportServer";
import { PERMISSION, questionCard, SHOPIFY_SCOPE, type PermissionCard, type PermissionKind } from "./storeCards";
import { changesFrom, FIELD_LABEL, type Edits, type StoreItem, type StoreKind } from "./storeEdit";
import { fits, rankFixes, SHORT, sinceFix, type FixProduct, type FixPrompt } from "./storeFixes";
import { storeOf, type OpenStore } from "./storeServer";
import { shopifyByUrl, shopifyCollections, shopifyScopes } from "./storeShopify";
import { wooByUrl } from "./storeWoo";
import { brandOf, type BrandRef } from "./zippieBrand";
import type { ToolCtx, ZippieTool } from "./zippieTools";

const DAYS = 30;
const DAY_MS = 86_400_000;
const LIST = 25;
/** Longer than this and Zippie sees only the start, so it can add to the description but not rewrite it. */
const HTML_MAX = 40_000;
const LATER = "Product fixes turn on after the next update.";

const str = (v: unknown, n = 300) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const daysAgo = (n: number) => dayOf(Date.now() - n * DAY_MS);
const plain = (e: unknown, where: string) => new ToolError(e instanceof ToolError || (e as { final?: boolean })?.final ? (e as Error).message : report(e, where).error);

type CatalogRow = FixProduct & { external_id: string; source_id: string; price_min: number | null; currency: string | null };
type Source = { id: string; kind: string; name: string | null; products: number; synced_at: string | null; health?: FeedHealth | null };

/** The brand's products and where they come from. A store's own list wins over Merchant Center's and a file's copy of it. */
async function catalogOf(ctx: ToolCtx, brand: BrandRef) {
  const { data: sources } = await ctx.db.from("shop_sources").select("*").eq("brand_id", brand.id);
  const all = (sources ?? []) as Source[];
  const cols = "id, external_id, source_id, title, url, product_type, in_stock, price_min, currency";
  const read = (c: string) => ctx.db.from("shop_catalog").select(c).eq("brand_id", brand.id).order("title").limit(5000);
  let { data, error } = await read(`${cols}, facts`);
  if (error) ({ data, error } = await read(cols)); // before supabase/122_store_skills.sql
  if (error) throw new Error(error.message);
  const store = new Set(all.filter((s) => s.kind === "shopify" || s.kind === "woocommerce").map((s) => s.id));
  const rows = ((data ?? []) as unknown as (Omit<CatalogRow, "type"> & { product_type: string | null })[]).map((r) => ({ ...r, facts: r.facts ?? null, type: r.product_type }));
  const own = rows.filter((r) => store.has(r.source_id));
  return { sources: all, products: (own.length ? own : rows) as CatalogRow[] };
}

/** The shopping questions tracked now, and what the answers showed in a stretch of days. */
async function shoppingOf(ctx: ToolCtx, brand: BrandRef, from: string) {
  const [{ data: prompts }, rows] = await Promise.all([ctx.db.from("shop_prompts").select("id, prompt, category").eq("brand_id", brand.id).eq("active", true), rowsBetween(ctx.db, brand.id, from, daysAgo(-1))]);
  return { prompts: (prompts ?? []) as FixPrompt[], rows };
}

/** The questions a product is up against: the ones it was shown for, and those about its product type. */
const questionsOf = (p: { id: string; type: string | null }, prompts: FixPrompt[], rows: DailyRow[]) => {
  const shown = new Set(rows.filter((r) => r.stats.products[p.id]).map((r) => r.prompt_id));
  return prompts.filter((q) => shown.has(q.id) || fits(q.category, p.type));
};

const kindOf = (v: unknown): StoreKind => (v === "collection" ? "collection" : "product");

/** The one item a person means, by name, address or id. Asks when several fit. */
function pick<T extends { title: string; url: string | null }>(list: T[], want: string, ids: (x: T) => string[], what: string): T | null {
  const w = want.toLowerCase();
  const link = (u: string | null) => (u ?? "").toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[?#].*$/, "").replace(/\/$/, "");
  const exact = list.find((x) => ids(x).includes(want) || x.title.toLowerCase() === w || (w.includes("/") && x.url && link(x.url) === link(w)));
  if (exact || w.includes("://")) return exact ?? null;
  const hits = list.filter((x) => x.title.toLowerCase().includes(w));
  if (hits.length > 1) throw new ToolError(`Several ${what} fit that name: ${hits.slice(0, 8).map((x) => x.title).join(", ")}${hits.length > 8 ? " and more" : ""}. Say which one.`);
  return hits[0] ?? null;
}

type Found = { brand: BrandRef; store: OpenStore | null; kind: StoreKind; item: StoreItem | null; row: CatalogRow | null };

/** The product or collection a tool is about, read from the store as it is now. item is null when only its page can be read. */
async function find(ctx: ToolCtx, args: Record<string, unknown>): Promise<Found> {
  const brand = await brandOf(ctx, args.brand);
  const kind = kindOf(args.kind);
  const want = str(args.product, 500);
  if (!want) throw new ToolError("Say which product, by its name or address.");
  try {
    const [store, catalog] = await Promise.all([storeOf(ctx.db, ctx.ws, brand.id), catalogOf(ctx, brand)]);
    if (kind === "collection") {
      if (store?.kind !== "shopify") throw new ToolError("Collections can be read on Shopify stores only.");
      const hit = pick(await shopifyCollections(store.config), want, (x) => [x.id], "collections");
      if (!hit) throw new ToolError(`${store.name} has no collection called "${want}". get_store_fixes with what: collections lists them.`);
      return { brand, store, kind, item: { ...(await store.store.read(kind, hit.id)), url: hit.url }, row: null };
    }
    const row = pick(catalog.products, want, (p) => [p.id, p.external_id, `gid://shopify/Product/${p.external_id}`], "products");
    const fromStore = row && store && catalog.sources.some((s) => s.id === row.source_id && s.kind === store.kind);
    const id = fromStore ? row.external_id : store && (row?.url || /^https?:/.test(want)) ? await (store.kind === "shopify" ? shopifyByUrl(store.config, row?.url ?? want) : wooByUrl(store.config, row?.url ?? want)) : null;
    if (store && id) {
      const item = await store.store.read("product", id);
      return { brand, store, kind, item: { ...item, url: item.url ?? row?.url ?? null }, row };
    }
    if (!row) throw new ToolError(catalog.products.length ? `${brand.name}'s products don't include "${want}". get_store_fixes lists them.` : `Zippie can't see ${brand.name}'s products yet. Call ask_permission with kind catalog.`);
    return { brand, store, kind, item: null, row };
  } catch (e) {
    throw plain(e, "zippie store");
  }
}

/** What AI showed and said when shoppers asked the questions this product is up against. */
async function answersFor(ctx: ToolCtx, brand: BrandRef, row: CatalogRow | null) {
  if (!row) return null;
  const { prompts, rows } = await shoppingOf(ctx, brand, daysAgo(DAYS));
  const mine = questionsOf(row, prompts, rows);
  if (!mine.length) return { questions: [], note: "No tracked shopping question is about this product type. add_shopping_prompts can track one." };
  const { data: cards } = await ctx.db.from("shop_cards").select("prompt, title, price, currency, verdict, rival, product_id, text, day").eq("brand_id", brand.id).in("prompt", mine.map((q) => q.prompt)).gte("day", daysAgo(DAYS)).order("day", { ascending: false }).limit(400);
  type C = { prompt: string; title: string; price: number | null; currency: string | null; verdict: string | null; rival: string | null; product_id: string | null; text: string | null };
  const list = (cards ?? []) as C[];
  const seen = new Set<string>();
  const others = list.filter((c) => c.verdict === "other" && c.product_id === null && !seen.has(c.title) && Boolean(seen.add(c.title))).sort((a, b) => Number(Boolean(b.text)) - Number(Boolean(a.text)));
  return {
    days: DAYS,
    questions: mine.map((q) => {
      const own = rows.filter((r) => r.prompt_id === q.id);
      return { question: q.prompt, answers_with_products: own.reduce((n, r) => n + r.card_runs, 0), showed_this_product: own.reduce((n, r) => n + (r.stats.products[row.id]?.runs ?? 0), 0) };
    }),
    said_about_this_product: [...new Set(list.filter((c) => c.product_id === row.id && c.text).map((c) => c.text!.slice(0, 600)))].slice(0, 3),
    rivals_shown: others.slice(0, 8).map((c) => ({ title: c.title, brand: c.rival, price: c.price, currency: c.currency, question: c.prompt, ai_said: c.text?.slice(0, 600) ?? null })),
  };
}

/** Has the person's store already allowed this? Null: the store isn't Shopify, so there's nothing to allow. */
async function allows(store: OpenStore, kind: "products" | "pictures"): Promise<boolean | null> {
  if (store.kind !== "shopify") return null;
  const scopes = await shopifyScopes(store.config);
  return scopes.includes(SHOPIFY_SCOPE[kind]) || (kind === "pictures" && scopes.includes("write_themes"));
}

function attended(ctx: ToolCtx) {
  if (ctx.unattended) throw new ToolError("Nobody is watching an automation, so it can't ask. Go with the most sensible choice and say what you assumed, or say what the person needs to do.");
}

const BRAND = { brand: { type: "string", description: "Brand name or domain. Leave out for the chat's brand." } } as const;
const ITEM = {
  ...BRAND,
  product: { type: "string", description: "The product's or collection's name, address or id." },
  kind: { type: "string", enum: ["product", "collection"], description: "Default product." },
} as const;

export const STORE_TOOLS: ZippieTool[] = [
  {
    name: "ask_person",
    label: "Asking you",
    description:
      "Ask the person something with a card of answers to press. Use it only when two answers would lead to different work and the tools can't tell you which: look first, and when one answer is clearly the sensible one, take it and say so instead. One to three questions, each with two to four short answers; the card adds a box for their own words and a Skip. Your turn ends after it, and their answers come back as their next message. A skipped question means go with your best guess and say what it is: never ask it again.",
    input_schema: {
      type: "object",
      properties: {
        questions: {
          type: "array",
          minItems: 1,
          maxItems: 3,
          items: { type: "object", properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 4 }, many: { type: "boolean", description: "True when more than one answer can be picked." } }, required: ["question", "options"] },
        },
      },
      required: ["questions"],
    },
    async run(ctx, args, emit) {
      attended(ctx);
      const card = questionCard(args.questions);
      if (!card) throw new ToolError("Give each question two to four different answers.");
      emit({ type: "question", card });
      return { question_card: card, note: "The card is in the chat. End your turn now with at most one short line, and don't repeat the questions." };
    },
  },
  {
    name: "ask_permission",
    label: "Asking for permission",
    description:
      "Ask the person to let Zippie reach something it needs, with a card that has an Allow button. Use it at the moment the work needs it, never ahead of time. kind: products (change products and collections on Shopify), pictures (change picture descriptions on Shopify), catalog (see the products a brand sells), analytics (count orders from Google Analytics). It answers already_allowed when there's nothing to ask, so go on. Only the button gives permission: a yes in the chat doesn't. If they'd rather not, do the work another way, like giving them the text to paste.",
    input_schema: { type: "object", properties: { ...BRAND, kind: { type: "string", enum: Object.keys(PERMISSION) }, why: { type: "string", description: "One plain sentence on what you'll do with it, for this person's ask." } }, required: ["kind", "why"] },
    async run(ctx, args, emit) {
      attended(ctx);
      const kind = str(args.kind, 20) as PermissionKind;
      if (!PERMISSION[kind]) throw new ToolError(`Pick a kind: ${Object.keys(PERMISSION).join(", ")}.`);
      const brand = await brandOf(ctx, args.brand);
      const done = { already_allowed: true, note: "Go on with the work." };
      let store: PermissionCard["store"] = null;
      if (kind === "catalog") {
        const { count } = await ctx.db.from("shop_sources").select("id", { count: "exact", head: true }).eq("brand_id", brand.id);
        if (count) return done;
      } else if (kind === "analytics") {
        const g = await googleFor(ctx.db, brand.id);
        if (g?.conn && g.brand.ga4_property) return done;
      } else {
        try {
          const s = await storeOf(ctx.db, ctx.ws, brand.id);
          if (!s) throw new ToolError("No store is connected. Call show_setup with kind cms and platform shopify.");
          if ((await allows(s, kind)) !== false) return done;
          store = { connectionId: s.id, name: s.name, signIn: oauthReady("shopify") && stateReady() && Boolean(shopDomain(s.config.shop ?? "")) };
        } catch (e) {
          throw plain(e, "zippie permission");
        }
      }
      const { data: member } = await ctx.db.from("workspace_members").select("role").eq("workspace_id", ctx.ws).eq("user_id", ctx.userId).maybeSingle();
      const card: PermissionCard = { kind, why: str(args.why, 300), store, admin: ["owner", "admin"].includes(String(member?.role)) };
      emit({ type: "permission", card });
      return { permission_card: card, note: "The card is in the chat. End your turn now with at most one short line. When they've allowed it, their next message says so: try the work again then." };
    },
  },
  {
    name: "get_store_fixes",
    label: "Looking for product fixes",
    description: `What to fix on a brand's store, with the products that miss the most shopping answers first: short or missing descriptions, no FAQ, missing barcodes, pictures without a description, no SEO description, wrong prices or out of stock products shown by AI, and Google Merchant Center's own problems. Missed answers are the last ${DAYS} days' AI answers that showed products for the product's questions, but not this product. Reads what's already been checked: free, uses no tasks. what: collections lists the store's collections instead (Shopify).`,
    input_schema: { type: "object", properties: { ...BRAND, what: { type: "string", enum: ["products", "collections"] }, limit: { type: "number", description: `How many to list, up to 60. Default ${LIST}.` } } },
    async run(ctx, args) {
      const brand = await brandOf(ctx, args.brand);
      const limit = Math.min(60, Math.max(1, Number(args.limit) || LIST));
      if (args.what === "collections") {
        try {
          const store = await storeOf(ctx.db, ctx.ws, brand.id);
          if (store?.kind !== "shopify") throw new ToolError("Collections can be read on Shopify stores only.");
          const list = (await shopifyCollections(store.config)).map((c) => {
            const words = textOf(c.html).split(/\s+/).filter(Boolean).length;
            return { title: c.title, url: c.url, products: c.products, problems: [...(words === 0 ? ["No description"] : words < SHORT ? [`Short description (${words} words)`] : []), ...(c.seoDescription ? [] : ["No SEO description"])] };
          });
          const bad = list.filter((c) => c.problems.length).sort((a, b) => b.products - a.products);
          return { brand: brand.name, store: store.name, collections: list.length, to_fix: bad.length, order: "The ones with the most products first.", list: bad.slice(0, limit) };
        } catch (e) {
          throw plain(e, "zippie collections");
        }
      }
      const catalog = await catalogOf(ctx, brand);
      if (!catalog.sources.length) throw new ToolError(`Zippie can't see ${brand.name}'s products yet. Call ask_permission with kind catalog.`);
      if (!catalog.products.length) throw new ToolError(`${brand.name}'s products are still being read. Try again in a few minutes.`);
      const [{ prompts, rows }, { data: cards }] = await Promise.all([
        shoppingOf(ctx, brand, daysAgo(DAYS)),
        ctx.db.from("shop_cards").select("product_id, flags").eq("brand_id", brand.id).gte("day", daysAgo(DAYS)).not("product_id", "is", null).overlaps("flags", ["own_price", "out_of_stock"]).limit(5000),
      ]);
      const flags = new Map<string, Record<string, number>>();
      for (const c of (cards ?? []) as { product_id: string; flags: string[] }[]) {
        const f = flags.get(c.product_id) ?? {};
        for (const k of c.flags) f[k] = (f[k] ?? 0) + 1;
        flags.set(c.product_id, f);
      }
      const r = rankFixes(catalog.products, prompts, rows, flags);
      const health = catalog.sources.find((s) => s.kind === "merchant")?.health;
      return {
        brand: brand.name,
        sources: catalog.sources.map((s) => ({ kind: s.kind, name: s.name, products: s.products, read: s.synced_at })),
        products: catalog.products.length,
        to_fix: r.rows.length,
        nothing_to_fix: r.fine,
        ...(r.unread ? { not_checked_yet: r.unread, not_checked_note: "Their descriptions haven't been read. They're read at the next catalog sync, unless they came from a file." } : {}),
        order: r.ranked ? "Most missed answers first." : "Too few AI shopping answers to rank by missed answers, so the ones with the most problems come first. Say so.",
        list: r.rows.slice(0, limit).map((x) => ({ title: x.title, url: x.url, problems: x.problems, missed_answers: x.missed, answers_checked: x.answers, shown_in: x.shown, questions: x.questions.slice(0, 5) })),
        merchant_center: health ? { items: health.items, status: health.status, problems: health.issues.slice(0, 12), missing: health.missing } : null,
      };
    },
  },
  {
    name: "read_product",
    label: "Reading the product",
    description:
      "Read one product or collection from the store as it is right now: its description (HTML), FAQs, SEO title and description, product type, options, details, prices, variants with barcodes and pictures with their descriptions. For a product it also gives the shopping questions it's up against, how often AI showed it, and the rivals AI showed with what it said about them. Read it before you write anything for it. Free.",
    input_schema: { type: "object", properties: ITEM, required: ["product"] },
    async run(ctx, args) {
      const f = await find(ctx, args);
      const shopping = f.kind === "product" ? await answersFor(ctx, f.brand, f.row) : null;
      if (f.item) {
        const i = f.item;
        return {
          brand: f.brand.name,
          store: f.store!.name,
          kind: i.kind,
          id: i.id,
          title: i.title,
          url: i.url,
          description_html: i.html.slice(0, HTML_MAX),
          ...(i.html.length > HTML_MAX ? { description_cut: "Only the start is here, so don't rewrite it. Adding an FAQ is fine." } : {}),
          faqs: faqsIn(i.html),
          seo: i.seo ?? "Not readable here",
          product_type: i.type,
          pictures: i.images,
          variants: i.variants,
          details: i.about,
          can_change: f.store!.store.fields[i.kind].map((x) => FIELD_LABEL[x]),
          ai_shopping: shopping,
        };
      }
      const row = f.row!;
      const page = row.url ? await safeFetch(row.url, { timeout: 15_000, maxBytes: 2_500_000 }) : null;
      return {
        brand: f.brand.name,
        title: row.title,
        url: row.url,
        product_type: row.type,
        price: row.price_min,
        currency: row.currency,
        in_stock: row.in_stock,
        page_text: page?.ok ? textOf(page.body).slice(0, 15_000) : null,
        faqs: page?.ok ? faqsIn(page.body) : [],
        note: "This product isn't in a connected store Zippie can edit, so write the new text for the person to paste.",
        ai_shopping: shopping,
      };
    },
  },
  {
    name: "propose_product_changes",
    label: "Preparing the product fix",
    description: `Prepare a fix for one product or collection: a review card shows each part before and after, the person approves and applies it to the store, and can undo it. Read it with read_product first, and write from what's true there: never invent a material, size, claim, review or barcode, and ask when a fact you need is missing. Give only the parts you want to change. Never touches prices, stock, the address, options or whether it's published. Uses ${TASK_COST.product} tasks.`,
    input_schema: {
      type: "object",
      properties: {
        ...ITEM,
        description_html: { type: "string", description: "The whole new description: p, h2 to h4, ul, ol, li, strong, em, table and a (with href) only. Keep every picture, video and embed that's in the current one, with the same tags." },
        faq: { type: "array", maxItems: 10, items: { type: "object", properties: { question: { type: "string" }, answer: { type: "string" } }, required: ["question", "answer"] }, description: "Added after the description, when it has no FAQ yet. Products only." },
        seo_title: { type: "string" },
        seo_description: { type: "string" },
        product_type: { type: "string", description: "The store's own words for what it is, like Trail running shoes." },
        barcodes: { type: "array", items: { type: "object", properties: { variant_id: { type: "string" }, barcode: { type: "string" } }, required: ["variant_id", "barcode"] }, description: "Only real ones the person gave you, for variants with none." },
        pictures: { type: "array", items: { type: "object", properties: { id: { type: "string" }, alt: { type: "string" } }, required: ["id", "alt"] }, description: "What each picture shows, for people who can't see it." },
        why: { type: "string", description: "One line on why this helps, for the review card." },
      },
      required: ["product"],
    },
    async run(ctx, args, emit) {
      const locked = await requireWriter(ctx.ws);
      if (locked) throw new ToolError(((await locked.json()) as { error: string }).error);
      const f = await find(ctx, args);
      if (!f.item || !f.store) throw new ToolError("This product isn't in a connected store Zippie can edit. Give the person the text to paste instead.");
      const { item, store } = { item: f.item, store: f.store };
      if (args.description_html && item.html.length > HTML_MAX) throw new ToolError("This description is too long to rewrite safely. Add an FAQ instead, or give the person the text.");
      let changes;
      try {
        changes = changesFrom(item, args as Edits, store.store.fields[item.kind]);
      } catch (e) {
        throw new ToolError((e as Error).message);
      }
      if (!changes.length) throw new ToolError("Nothing here is different from what the store has now.");
      try {
        for (const kind of ["products", "pictures"] as const) {
          const needed = changes.some((c) => (c.field === "alt") === (kind === "pictures"));
          if (needed && (await allows(store, kind)) === false) throw new ToolError(`${store.name} hasn't allowed this yet. Call ask_permission with kind ${kind} first.`);
        }
      } catch (e) {
        throw plain(e, "zippie permission");
      }
      const took = await take(ctx.ws, "tasks", TASK_COST.product, { refundIfFree: false, brandId: f.brand.id });
      if (!took.ok) throw new ToolError(((await took.response.json()) as { error: string }).error);
      const title = `Product fix: ${item.title}`.replace(/^Product/, item.kind === "collection" ? "Collection" : "Product").slice(0, 200);
      const { data: set, error } = await ctx.db.from("change_sets").insert({ workspace_id: ctx.ws, connection_id: store.id, thread_id: ctx.threadId, play: STORE, title, status: "ready", step: "Ready to review", created_by: ctx.userId }).select("id").single();
      const failed = error ?? (await ctx.db.from("changes").insert(changes.map((c) => ({ change_set_id: set!.id, workspace_id: ctx.ws, target_type: item.kind, target_id: item.id, url: item.url, label: FIELD_LABEL[c.field], field: c.field, before: c.before, after: c.after, note: c.note || str(args.why, 300) })))).error;
      if (failed) {
        await took.giveBack();
        if (set) await ctx.db.from("change_sets").delete().eq("id", set.id);
        throw /check constraint/.test(failed.message) ? new ToolError(LATER) : new Error(failed.message);
      }
      emit({ type: "changeset", id: set!.id, title });
      return { change_set_id: set!.id, tasks_used: TASK_COST.product, parts: changes.map((c) => FIELD_LABEL[c.field]), note: "A review card is in the chat. The person approves each part, then applies it. Nothing is on the store yet, so say that in one line and don't repeat the text." };
    },
  },
  {
    name: "get_store_results",
    label: "Reading the results",
    description:
      "What AI brings a store: orders and sales from visitors sent by ChatGPT, Perplexity, Gemini, Claude, Copilot and others (Google Analytics), next to the period before and the whole store. Also each fixed product's share of shopping answers before and since its fix. Free.",
    input_schema: { type: "object", properties: { ...BRAND, days: { type: "number", enum: [7, 30, 90], description: "Default 30." } } },
    async run(ctx, args) {
      const brand = await brandOf(ctx, args.brand);
      const days = [7, 30, 90].includes(Number(args.days)) ? Number(args.days) : 30;
      const [orders, fixes] = await Promise.all([aiOrders(ctx, brand, days), fixResults(ctx, brand)]);
      return { brand: brand.name, days, orders_from_ai: orders, fixed_products: fixes };
    },
  },
];

const nums = (r?: ReportRow) => (r?.metricValues ?? []).map((v) => Number(v.value) || 0);
const sale = ([visits = 0, orders = 0, revenue = 0]: number[]) => ({ visits, orders, revenue: Math.round(revenue * 100) / 100 });

async function aiOrders(ctx: ToolCtx, brand: BrandRef, days: number) {
  const g = await googleFor(ctx.db, brand.id);
  if (!g?.conn || !g.brand.ga4_property) return { connected: false, note: "Google Analytics isn't connected, so orders can't be counted. ask_permission with kind analytics asks for it." };
  const metrics = ["sessions", "ecommercePurchases", "purchaseRevenue"].map((name) => ({ name }));
  const ai = { filter: { fieldName: "sessionSource", inListFilter: { values: AI_HOSTS, caseSensitive: false } } };
  // Whole days up to yesterday: today isn't over.
  const now = [{ startDate: `${days}daysAgo`, endDate: "yesterday" }];
  const before = [{ startDate: `${days * 2}daysAgo`, endDate: `${days + 1}daysAgo` }];
  try {
    const [byAi, was, all] = await runReports(await accessToken(g.conn.refresh_token), g.brand.ga4_property, [
      { dateRanges: now, dimensions: [{ name: "sessionSource" }], metrics, dimensionFilter: ai, limit: 200 },
      { dateRanges: before, metrics, dimensionFilter: ai },
      { dateRanges: now, metrics },
    ]);
    const engines = new Map<string, number[]>();
    for (const r of byAi) {
      const name = aiSourceOf(r.dimensionValues?.[0]?.value ?? "") ?? "Other AI";
      engines.set(name, nums(r).map((n, i) => n + (engines.get(name)?.[i] ?? 0)));
    }
    const total = [...engines.values()].reduce((a, b) => a.map((n, i) => n + b[i]), [0, 0, 0]);
    return {
      connected: true,
      from_ai: sale(total),
      from_ai_the_period_before: sale(nums(was[0])),
      whole_store: sale(nums(all[0])),
      by_ai: [...engines].map(([name, n]) => ({ name, ...sale(n) })).sort((a, b) => b.revenue - a.revenue || b.visits - a.visits),
      note: `Revenue is in the currency set in Google Analytics. It counts visits that came straight from an AI's link, so a shopper who came back later another way isn't in it.${nums(all[0])[1] ? "" : " Google Analytics recorded no orders at all, so its purchase tracking is probably not set up."}`,
    };
  } catch (e) {
    return { connected: true, error: report(e, "zippie store orders").error };
  }
}

/** Each product fixed from the chat, with its share of its questions' answers before and since. */
async function fixResults(ctx: ToolCtx, brand: BrandRef) {
  const { data: sets } = await ctx.db.from("change_sets").select("id").eq("workspace_id", ctx.ws).eq("play", STORE).order("created_at", { ascending: false }).limit(200);
  if (!sets?.length) return [];
  const { data } = await ctx.db.from("changes").select("target_id, field, applied_at").in("change_set_id", sets.map((s) => s.id)).eq("target_type", "product").eq("status", "applied");
  const { products } = await catalogOf(ctx, brand);
  const fixed = new Map<string, { row: CatalogRow; day: string; parts: Set<string> }>();
  for (const c of (data ?? []) as { target_id: string; field: keyof typeof FIELD_LABEL; applied_at: string }[]) {
    const row = products.find((p) => p.external_id === c.target_id.split("/").pop());
    if (!row) continue; // another brand's product, or one that left the store
    const day = c.applied_at.slice(0, 10);
    const had = fixed.get(row.id);
    fixed.set(row.id, { row, day: had && had.day < day ? had.day : day, parts: (had?.parts ?? new Set()).add(FIELD_LABEL[c.field]) });
  }
  if (!fixed.size) return [];
  const first = [...fixed.values()].map((f) => f.day).sort()[0];
  const { prompts, rows } = await shoppingOf(ctx, brand, dayOf(Math.max(Date.parse(first) - 60 * DAY_MS, Date.now() - 365 * DAY_MS)));
  return [...fixed.values()].slice(0, 50).map(({ row, day, parts }) => ({ title: row.title, fixed_on: day, parts: [...parts], ...sinceFix(row.id, day, questionsOf(row, prompts, rows).map((q) => q.id), rows) }));
}
