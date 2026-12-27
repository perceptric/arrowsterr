// Zippie fixing a store's products from the chat (zippieStore.ts): permission first, then a card, then the store, then
// undo. Shopify, WooCommerce and Google Analytics are faked at fetch, so the real requests and charging run.
import assert from "node:assert/strict";
import { register } from "node:module";
import { beforeEach, test } from "node:test";
import { fakeDb } from "./fakeDb.ts";

process.env.SUPABASE_URL = "https://db.test";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.test";
process.env.SUPABASE_SECRET_KEY = "test";
process.env.SHOPIFY_CLIENT_ID = "app";
process.env.SHOPIFY_CLIENT_SECRET = "shh";
process.env.GOOGLE_CLIENT_ID = "g";
process.env.GOOGLE_CLIENT_SECRET = "g";

type Product = { html: string; seo: { title: string | null; description: string | null }; type: string; barcode: string | null; alt: string | null; price: string };
const fresh = (): Product => ({ html: '<p>A light shoe.</p><img src="https://cdn.shop/a.jpg">', seo: { title: "Trail Shoe", description: null }, type: "Trail Shoes", barcode: null, alt: null, price: "120.00" });
const net = { scopes: ["read_products"] as string[], product: fresh(), ops: [] as { op: string; variables: Record<string, unknown> }[], taken: 0, givenBack: 0, woo: { html: "<p>Mug</p>", alt: "" }, sent: [] as { url: string; body: unknown }[], analytics: [] as unknown[] };

function shopify(query: string, v: Record<string, unknown>) {
  const op = query.match(/^(?:query|mutation)\s+(\w+)/)?.[1] ?? "";
  net.ops.push({ op, variables: v });
  const p = net.product;
  const ok = { userErrors: [] };
  if (op === "Scopes") return { currentAppInstallation: { accessScopes: net.scopes.map((handle) => ({ handle })) } };
  if (op === "ByHandle") return { productByIdentifier: v.handle === "trail-shoe" ? { id: "gid://shopify/Product/1" } : null };
  if (op === "Product")
    return {
      product: {
        id: "gid://shopify/Product/1", title: "Trail Shoe", handle: "trail-shoe", status: "ACTIVE", descriptionHtml: p.html, productType: p.type, vendor: "Acme", tags: [], onlineStoreUrl: "https://acme.com/products/trail-shoe", seo: p.seo,
        options: [{ name: "Size", optionValues: [{ name: "8" }] }],
        metafields: { nodes: [{ namespace: "custom", key: "lining", value: "Gore-Tex" }] },
        media: { nodes: [{ id: "gid://shopify/MediaImage/9", alt: p.alt, mediaContentType: "IMAGE", preview: { image: { url: "https://cdn.shop/a.jpg" } } }] },
        variants: { nodes: [{ id: "gid://shopify/ProductVariant/5", title: "8", barcode: p.barcode, sku: "A8", price: p.price, availableForSale: true }] },
      },
    };
  if (op === "SaveProduct") {
    const x = v.product as Record<string, unknown>;
    if ("descriptionHtml" in x) p.html = String(x.descriptionHtml);
    if ("seo" in x) p.seo = x.seo as Product["seo"];
    if ("productType" in x) p.type = String(x.productType);
    return { productUpdate: { product: { descriptionHtml: p.html }, ...ok } };
  }
  if (op === "SaveBarcodes") return ((p.barcode = (v.variants as { barcode: string | null }[])[0].barcode), { productVariantsBulkUpdate: ok });
  if (op === "SavePictures") return ((p.alt = (v.files as { alt: string }[])[0].alt), { fileUpdate: ok });
  if (op === "Collections") return { shop: { primaryDomain: { url: "https://acme.com" } }, collections: { nodes: [{ id: "gid://shopify/Collection/3", title: "Shoes", handle: "shoes", descriptionHtml: "", seo: { description: null }, productsCount: { count: 12 } }] } };
  throw new Error(`no answer for ${op}`);
}
const gaRow = (source: string | null, n: number[]) => ({ ...(source ? { dimensionValues: [{ value: source }] } : {}), metricValues: n.map((x) => ({ value: String(x) })) });
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  const body = init?.body && String(init.body).startsWith("{") ? JSON.parse(String(init.body)) : null;
  if (url.startsWith("https://acme.myshopify.com/admin/api/")) return Response.json({ data: shopify(body.query, body.variables) });
  if (url.startsWith("https://mugs.com/wp-json/")) {
    if (body) net.sent.push({ url: url.split("/wp-json/")[1], body });
    if (body?.description !== undefined) net.woo.html = body.description;
    if (body?.alt_text !== undefined) net.woo.alt = body.alt_text;
    return Response.json({ id: 7, name: "Mug", permalink: "https://mugs.com/product/mug", description: net.woo.html, images: [{ id: 70, src: "https://mugs.com/m.jpg", alt: net.woo.alt }], status: "publish" });
  }
  if (url.startsWith("https://oauth2.googleapis.com/")) return Response.json({ access_token: "t" });
  if (url.includes("batchRunReports")) {
    net.analytics.push(...body.requests);
    return Response.json({ reports: [{ rows: [gaRow("chatgpt.com", [100, 4, 480]), gaRow("chat.openai.com", [10, 1, 20.5]), gaRow("perplexity.ai", [30, 0, 0])] }, { rows: [gaRow(null, [50, 1, 100])] }, { rows: [gaRow(null, [5000, 90, 9000])] }] });
  }
  if (url.includes("/rpc/take_tasks")) return (net.taken += body.p_n), Response.json(0);
  if (url.includes("/rpc/give_back_tasks")) return (net.givenBack += body.p_plan_n + body.p_pack_n), Response.json(null);
  if (url.startsWith("https://db.test")) return Response.json([]);
  throw new Error(`no network in tests: ${url}`);
}) as typeof fetch;

register(new URL("./fixtures/loader/hooks.mjs", import.meta.url));
const { ZIPPIE_TOOLS } = await import("../src/lib/zippieTools.ts");
const { toolDefs } = await import("../src/lib/ask.ts");
const { applySet, undoSet } = await import("../src/lib/plays.ts");
const { oauthUrl } = await import("../src/lib/cmsTokens.ts");
const { seal } = await import("../src/lib/google.ts");
const { answersText, questionCard } = await import("../src/lib/storeCards.ts");

const WS = "11111111-1111-4111-8111-111111111111";
const ME = "22222222-2222-4222-8222-222222222222";
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const daily = (d: number, prompt_id: string, card_runs: number, products: Record<string, number>) => ({ brand_id: "b1", day: day(d), engine: "gpt", prompt_id, runs: card_runs, card_runs, cards: card_runs, stats: { you: { runs: 0, cards: 0, pos: 0, vis: 0 }, products: Object.fromEntries(Object.entries(products).map(([k, runs]) => [k, { runs, cards: runs, pos: runs, vis: runs }])), rivals: {}, stores: {}, flags: {}, sources: {} } });
const facts = { words: 3, faqs: 0, seo_description: false, pictures: 1, no_alt: 1, no_barcode: 1 };

function world() {
  const db = fakeDb({
    brands: [
      { id: "b1", workspace_id: WS, name: "Acme", domain: "acme.com", ga4_property: "123", created_at: "1" },
      { id: "b2", workspace_id: WS, name: "Mugs", domain: "mugs.com", created_at: "2" },
      { id: "b3", workspace_id: WS, name: "Empty", domain: "empty.com", created_at: "3" },
    ],
    cms_connections: [
      { id: "c1", workspace_id: WS, brand_id: "b1", kind: "shopify", name: "Acme store", config: { shop: "acme.myshopify.com", token: "x" }, created_at: "1" },
      { id: "c2", workspace_id: WS, brand_id: "b2", kind: "wordpress", name: "mugs.com", config: { siteUrl: "mugs.com", username: "u", appPassword: "p p" }, created_at: "2" },
    ],
    shop_sources: [
      { id: "s1", brand_id: "b1", kind: "shopify", cms_connection_id: "c1", name: "Acme store", products: 2 },
      { id: "s2", brand_id: "b2", kind: "woocommerce", cms_connection_id: "c2", name: "mugs.com", products: 1 },
    ],
    shop_catalog: [
      { id: "p1", brand_id: "b1", source_id: "s1", external_id: "1", title: "Trail Shoe", url: "https://acme.com/products/trail-shoe", product_type: "Trail Shoes", in_stock: true, facts },
      { id: "p2", brand_id: "b1", source_id: "s1", external_id: "2", title: "Trail Sock", url: "https://acme.com/products/trail-sock", product_type: "Socks", in_stock: true, facts: { ...facts, words: 0 } },
      { id: "p7", brand_id: "b2", source_id: "s2", external_id: "7", title: "Mug", url: "https://mugs.com/product/mug", product_type: "Mugs", in_stock: true, facts },
    ],
    shop_prompts: [{ id: "q1", brand_id: "b1", prompt: "best trail shoes", category: "trail shoes", active: true }],
    shop_daily: [daily(3, "q1", 20, { p1: 5 })],
    shop_cards: [
      { brand_id: "b1", prompt: "best trail shoes", day: day(3), title: "Rival Runner", rival: "Rival", verdict: "other", product_id: null, text: "Waterproof and light.", price: 99, currency: "USD", flags: [] },
      { brand_id: "b2", prompt: "best trail shoes", day: day(3), title: "Someone else's", rival: "X", verdict: "other", product_id: null, text: "no", flags: [] },
    ],
    workspace_members: [{ workspace_id: WS, user_id: ME, role: "owner" }],
    ga4_connections: [{ brand_id: "b1", refresh_token: seal("r"), scopes: "" }],
  });
  const events: Record<string, unknown>[] = [];
  const ctx = { db: db as never, ws: WS, userId: ME, canEdit: true, threadId: "t1", where: { brand: "Acme", brandId: "b1", page: "" } };
  const run = (name: string, args: Record<string, unknown> = {}, over = {}) => ZIPPIE_TOOLS.find((t) => t.name === name)!.run({ ...ctx, ...over }, args, (e) => events.push(e)) as Promise<Record<string, never>>;
  return { db, events, run };
}
const FIX = {
  product: "trail shoe",
  description_html: '<p>A light, waterproof trail shoe with a Gore-Tex lining.</p><img src="https://cdn.shop/a.jpg">',
  faq: [{ question: "Is it waterproof?", answer: "Yes. The Gore-Tex lining keeps water out on wet trails." }, { question: "Which sizes are there?", answer: "It comes in size 8 right now, for men and women." }],
  seo_description: "A light, waterproof trail shoe.",
  barcodes: [{ variant_id: "gid://shopify/ProductVariant/5", barcode: "012345678905" }],
};

beforeEach(() => {
  Object.assign(net, { scopes: ["read_products"], product: fresh(), ops: [], taken: 0, givenBack: 0, woo: { html: "<p>Mug</p>", alt: "" }, sent: [], analytics: [] });
});

test("nothing is prepared or charged until the store has allowed changes, and the card asks for exactly that", async () => {
  const { db, events, run } = world();
  await assert.rejects(run("propose_product_changes", FIX), /ask_permission with kind products/);
  assert.equal(net.taken, 0);
  assert.equal(db.tables.change_sets, undefined);
  const r = (await run("ask_permission", { kind: "products", why: "To put the new description on." })) as Record<string, unknown>;
  assert.deepEqual(r.permission_card, { kind: "products", why: "To put the new description on.", store: { connectionId: "c1", name: "Acme store", signIn: true }, admin: true });
  assert.equal(events[0].type, "permission");
  net.scopes = ["read_products", "write_products"];
  assert.deepEqual(await run("ask_permission", { kind: "products", why: "x" }), { already_allowed: true, note: "Go on with the work." });
  await assert.rejects(run("propose_product_changes", { product: "Trail Shoe", pictures: [{ id: "gid://shopify/MediaImage/9", alt: "Grey shoe" }] }), /kind pictures/, "pictures are their own permission");
});

test("a fix waits on a card, goes on the store when applied, and comes off again", async () => {
  net.scopes = ["write_products", "write_files"];
  const { db, events, run } = world();
  const start = structuredClone(net.product);
  const r = (await run("propose_product_changes", { ...FIX, pictures: [{ id: "gid://shopify/MediaImage/9", alt: "Grey trail shoe" }] })) as Record<string, unknown>;
  assert.equal(net.taken, 5);
  assert.deepEqual(net.product, start, "nothing on the store yet");
  assert.equal(events[0].type, "changeset");
  const set = db.tables.change_sets[0];
  assert.equal(r.change_set_id, set.id);
  assert.deepEqual([set.play, set.status, set.connection_id, set.title], ["store", "ready", "c1", "Product fix: Trail Shoe"]);
  assert.deepEqual(db.tables.changes.map((c) => [c.field, c.label]), [["description", "Description"], ["meta", "SEO title and description"], ["barcode", "Barcodes"], ["alt", "Picture descriptions"], ["faq", "FAQ"]]);
  db.tables.changes.forEach((c, i) => Object.assign(c, { id: i + 1, status: c.field === "barcode" ? "rejected" : "approved" }));
  await applySet(db as never, String(set.id));
  assert.deepEqual([set.status, set.step], ["applied", "4 applied"]);
  assert.match(net.product.html, /Gore-Tex lining\.<\/p>[\s\S]*Is it waterproof\?/);
  assert.equal(net.product.barcode, null, "a skipped part stays off");
  assert.equal(net.product.alt, "Grey trail shoe");
  for (const o of net.ops.filter((x) => x.op === "SaveProduct")) assert.deepEqual(Object.keys(o.variables.product as object).filter((k) => !["id", "descriptionHtml", "seo", "productType"].includes(k)), [], "only its own parts are ever sent");
  net.product.price = "99.00";
  await undoSet(db as never, String(set.id));
  assert.equal(set.status, "undone");
  assert.deepEqual(net.product, { ...start, seo: { title: "Trail Shoe", description: "" }, alt: "", price: "99.00" }, "the text is back, and the new price stays");
});

test("reading a product gives its facts, its questions and the rivals AI showed, from this brand only", async () => {
  const { run } = world();
  const r = (await run("read_product", { product: "https://www.acme.com/products/trail-shoe?variant=5" })) as Record<string, never>;
  assert.equal(r.product_type, "Trail Shoes");
  assert.match(JSON.stringify(r.details), /Gore-Tex/);
  assert.deepEqual((r.ai_shopping as { questions: unknown }).questions, [{ question: "best trail shoes", answers_with_products: 20, showed_this_product: 5 }]);
  assert.deepEqual((r.ai_shopping as { rivals_shown: { title: string }[] }).rivals_shown.map((x) => x.title), ["Rival Runner"]);
  await assert.rejects(run("read_product", { product: "trail" }), /Several products fit that name: Trail Shoe, Trail Sock/);
  await assert.rejects(run("read_product", { product: "mug" }), /don't include/, "another brand's product is not found");
  await assert.rejects(run("read_product", { product: "x" }, { where: { brand: "Empty", brandId: "b3", page: "" } }), /ask_permission with kind catalog/);
});

test("what to fix comes with missed answers, and collections are listed too", async () => {
  const { run } = world();
  const r = (await run("get_store_fixes")) as Record<string, never>;
  assert.deepEqual((r.list as { title: string; missed_answers: number }[]).map((x) => [x.title, x.missed_answers]), [["Trail Shoe", 15], ["Trail Sock", 0]]);
  assert.equal(net.taken, 0);
  const c = (await run("get_store_fixes", { what: "collections" })) as Record<string, never>;
  assert.deepEqual((c.list as { title: string; problems: string[] }[])[0].problems, ["No description", "No SEO description"]);
});

test("WooCommerce: the description and a picture's words, never the pictures list", async () => {
  const { db, run } = world();
  await run("propose_product_changes", { brand: "Mugs", product: "Mug", description_html: "<p>A stoneware mug.</p>", pictures: [{ id: "70", alt: "White mug" }] });
  assert.equal(db.tables.change_sets[0].connection_id, "c2");
  db.tables.changes.forEach((c, i) => Object.assign(c, { id: i + 1, status: "approved" }));
  await applySet(db as never, String(db.tables.change_sets[0].id));
  assert.deepEqual(net.sent, [{ url: "wc/v3/products/7", body: { description: "<p>A stoneware mug.</p>" } }, { url: "wp/v2/media/70", body: { alt_text: "White mug" } }]);
  await assert.rejects(run("propose_product_changes", { brand: "Mugs", product: "Mug", seo_title: "Mug" }), /can't be changed/);
});

test("results: orders from AI by assistant, and each fix before and since", async () => {
  const { db, run } = world();
  db.tables.change_sets = [{ id: "x1", workspace_id: WS, play: "store", created_at: "1" }];
  db.tables.changes = [{ change_set_id: "x1", target_type: "product", target_id: "gid://shopify/Product/1", field: "faq", status: "applied", applied_at: `${day(10)}T10:00:00Z` }];
  db.tables.shop_daily = [daily(20, "q1", 40, { p1: 4 }), daily(3, "q1", 40, { p1: 20 })];
  const r = (await run("get_store_results")) as Record<string, never>;
  const o = r.orders_from_ai as Record<string, unknown>;
  assert.deepEqual(o.from_ai, { visits: 140, orders: 5, revenue: 500.5 });
  assert.deepEqual(o.from_ai_the_period_before, { visits: 50, orders: 1, revenue: 100 });
  assert.deepEqual((o.by_ai as { name: string; orders: number }[]).map((x) => [x.name, x.orders]), [["ChatGPT", 5], ["Perplexity", 0]]);
  const f = (r.fixed_products as Record<string, unknown>[])[0];
  assert.deepEqual([f.title, f.share_before_pct, f.share_since_pct, f.verdict], ["Trail Shoe", 10, 50, "Shown more since the fix"]);
});

test("questions go out as a card, never from an automation", async () => {
  const { events, run } = world();
  const questions = [{ question: "Who is it for?", options: ["Runners", "Hikers", "Runners"] }, { question: "One answer only", options: ["Yes"] }];
  const r = (await run("ask_person", { questions })) as Record<string, unknown>;
  assert.deepEqual(r.question_card, { questions: [{ question: "Who is it for?", options: ["Runners", "Hikers"], many: false }] });
  assert.match(JSON.stringify(r), /^\{"question_card"/, "ask.ts and the reload find the card at the start of the result");
  assert.equal(events[0].type, "question");
  await assert.rejects(run("ask_person", { questions }, { unattended: true }), /Nobody is watching/);
  await assert.rejects(run("ask_permission", { kind: "products", why: "x" }, { unattended: true }), /Nobody is watching/);
  assert.equal(answersText(questionCard([...questions, { question: "Lined?", options: ["Yes", "No"] }])!, [["Hikers"], []]), "Who is it for?\nHikers\n\nLined?\nSkipped");
});

test("Shopify is asked for more only when it's needed, and viewers never see the fix tool", () => {
  const scope = (more?: string[]) => new URL(oauthUrl("shopify", "https://a.com", "s", "acme.myshopify.com", more)).searchParams.get("scope");
  assert.equal(scope(), "read_content,write_content,read_products");
  assert.equal(scope(["write_products", "write_orders"]), "read_content,write_content,read_products,write_products");
  assert.ok(!toolDefs(false).some((t) => t.name === "propose_product_changes"));
  assert.ok(toolDefs(true).some((t) => t.name === "propose_product_changes"));
});
