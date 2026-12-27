-- Zippie fixes products (docs/store-skills-plan.md). After 121_brand_separation.sql. Safe to run twice.

-- A change can be to a product or a collection in a store, not only a page, and to the parts only a product has.
alter table public.changes drop constraint if exists changes_target_type_check;
alter table public.changes add constraint changes_target_type_check check (target_type in ('post', 'page', 'media', 'product', 'collection'));
alter table public.changes drop constraint if exists changes_field_check;
alter table public.changes add constraint changes_field_check check (field in ('alt', 'meta', 'schema', 'faq', 'links', 'content', 'description', 'type', 'barcode'));

-- What each product's page has: words, questions answered, pictures without a description. Null when the source doesn't say.
alter table public.shop_catalog add column if not exists facts jsonb;

-- A WooCommerce store, read through the WordPress site already connected in Publishing sites.
alter table public.shop_sources drop constraint if exists shop_sources_kind_check;
alter table public.shop_sources add constraint shop_sources_kind_check check (kind in ('shopify', 'merchant', 'csv', 'woocommerce'));
