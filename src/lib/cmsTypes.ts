// CMS publishing, shared by the server and the browser. Secrets never come back to the browser.

/** What the sign-in says about a Shopify store with no blog. The connect page explains it (ConnectWizard.tsx). */
export const NO_BLOG = "No blog yet";

export type CmsKind = "wordpress" | "webflow" | "framer" | "shopify" | "hubspot" | "ghost" | "wix" | "contentful" | "sanity" | "strapi" | "webhook";
/** brand_id is the brand that publishes to it. backfilled: given to the first brand by 048_brand_integrations.sql, not moved yet. */
export type CmsConnection = { id: string; kind: CmsKind; name: string; created_at: string; brand_id?: string | null; backfilled?: boolean };

/** A brand's own publishing sites, out of the workspace's. */
export const sitesOf = <T extends { brand_id?: string | null }>(all: T[], brandId: string) => all.filter((c) => c.brand_id === brandId);

/** A draft publishes only to a site of its own brand, in its own workspace. A site or draft without a brand publishes nowhere. */
export function mayPublish(site: { workspace_id: string; brand_id: string | null }, draft: { workspace_id: string; brand_id: string | null }) {
  return Boolean(site.brand_id) && site.workspace_id === draft.workspace_id && site.brand_id === draft.brand_id;
}

/** The one-time notice to move sites: only with several brands, while a site the migration assigned is still unmoved. */
export const showMoveNotice = (brands: number, all: { backfilled?: boolean }[]) => brands > 1 && all.some((c) => c.backfilled);

/** Each CMS's logo, from its own site's icon at 128px. A webhook has no brand, so it draws its own icon. */
const icon = (domain: string) => `https://www.google.com/s2/favicons?domain=${domain}&sz=128`;
export const CMS_LOGO: Record<CmsKind, string | null> = {
  wordpress: icon("wordpress.org"),
  webflow: icon("webflow.com"),
  framer: icon("framer.com"),
  shopify: icon("shopify.com"),
  hubspot: icon("hubspot.com"),
  ghost: icon("ghost.org"),
  wix: icon("wix.com"),
  contentful: icon("contentful.com"),
  sanity: icon("sanity.io"),
  strapi: icon("strapi.io"),
  webhook: null,
};

export type CmsField = { id: string; label: string; placeholder: string; secret?: boolean; optional?: boolean };
export const CMS: { id: CmsKind; label: string; help: string; fields: CmsField[] }[] = [
  {
    id: "wordpress",
    label: "WordPress",
    help: "In WordPress, open Users → Profile → Application Passwords, add one named Arrowsterr and paste it here.",
    fields: [
      { id: "siteUrl", label: "Site address", placeholder: "https://example.com" },
      { id: "username", label: "Username", placeholder: "admin" },
      { id: "appPassword", label: "Application password", placeholder: "abcd efgh ijkl mnop qrst uvwx", secret: true },
    ],
  },
  {
    id: "webflow",
    label: "Webflow",
    help: "Sign in with Webflow, or open Site settings → Apps & integrations → API access, make a token with CMS read and write and paste it with the blog collection's ID.",
    fields: [
      { id: "token", label: "API token", placeholder: "", secret: true },
      { id: "collectionId", label: "Blog collection ID", placeholder: "64f1c2..." },
      { id: "bodyField", label: "Rich text field slug", placeholder: "post-body", optional: true },
      { id: "summaryField", label: "Summary field slug", placeholder: "post-summary", optional: true },
      { id: "imageField", label: "Image field slug", placeholder: "main-image", optional: true },
    ],
  },
  {
    id: "framer",
    label: "Framer",
    help: "In Framer, open your project's Site Settings → General → API Keys, create a key and paste it with the project's link.",
    fields: [
      { id: "projectUrl", label: "Project link", placeholder: "https://framer.com/projects/Website--abc123" },
      { id: "apiKey", label: "API key", placeholder: "", secret: true },
      { id: "collection", label: "Blog collection", placeholder: "Blog", optional: true },
    ],
  },
  {
    id: "shopify",
    label: "Shopify blog",
    help: "Sign in with Shopify, or open Settings → Apps → Develop apps, make an app with write_content and write_products access and paste its Admin API token with the blog ID from the blog's URL in your admin.",
    fields: [
      { id: "shop", label: "Store address", placeholder: "your-store.myshopify.com" },
      { id: "token", label: "Admin API token", placeholder: "shpat_...", secret: true },
      { id: "blogId", label: "Blog ID", placeholder: "84512345678" },
    ],
  },
  {
    id: "hubspot",
    label: "HubSpot",
    help: "Sign in with HubSpot, or open Settings → Integrations → Private apps, make an app with the content scope and paste its token with the blog ID from the blog's settings URL.",
    fields: [
      { id: "token", label: "Private app token", placeholder: "pat-...", secret: true },
      { id: "blogId", label: "Blog ID", placeholder: "12345678901" },
    ],
  },
  {
    id: "ghost",
    label: "Ghost",
    help: "In Ghost, open Settings → Integrations → Add custom integration and paste its Admin API key and API URL.",
    fields: [
      { id: "siteUrl", label: "API URL", placeholder: "https://example.ghost.io" },
      { id: "adminKey", label: "Admin API key", placeholder: "64f1...:a1b2...", secret: true },
    ],
  },
  {
    id: "wix",
    label: "Wix",
    help: "In your Wix account, open API Keys, create a key with Wix Blog and Members permissions, and paste it with your site's ID from its dashboard address.",
    fields: [
      { id: "apiKey", label: "API key", placeholder: "IST.eyJ...", secret: true },
      { id: "siteId", label: "Site ID", placeholder: "1a2b3c4d-..." },
    ],
  },
  {
    id: "contentful",
    label: "Contentful",
    help: "In Contentful, make a personal access token under Settings → CMA tokens. Paste it with your space ID and the ID of your blog post content type.",
    fields: [
      { id: "spaceId", label: "Space ID", placeholder: "a1b2c3d4e5f6" },
      { id: "token", label: "Personal access token", placeholder: "CFPAT-...", secret: true },
      { id: "contentType", label: "Content type ID", placeholder: "blogPost" },
      { id: "environment", label: "Environment", placeholder: "master", optional: true },
      { id: "titleField", label: "Title field ID", placeholder: "title", optional: true },
      { id: "bodyField", label: "Body field ID", placeholder: "body", optional: true },
      { id: "slugField", label: "Slug field ID", placeholder: "slug", optional: true },
      { id: "descriptionField", label: "Description field IDs", placeholder: "excerpt, seoDescription", optional: true },
      { id: "imageField", label: "Image field ID", placeholder: "featuredImage", optional: true },
      { id: "postUrl", label: "Post address", placeholder: "https://example.com/blog/{slug}", optional: true },
    ],
  },
  {
    id: "sanity",
    label: "Sanity",
    help: "In Sanity, add a token with Editor rights in your project's API settings. Paste it with the project ID and dataset.",
    fields: [
      { id: "projectId", label: "Project ID", placeholder: "a1b2c3d4" },
      { id: "dataset", label: "Dataset", placeholder: "production" },
      { id: "token", label: "API token", placeholder: "sk...", secret: true },
      { id: "docType", label: "Document type", placeholder: "post" },
      { id: "titleField", label: "Title field", placeholder: "title", optional: true },
      { id: "bodyField", label: "Body field", placeholder: "body", optional: true },
      { id: "slugField", label: "Slug field", placeholder: "slug", optional: true },
      { id: "descriptionField", label: "Description fields", placeholder: "excerpt, seo.description", optional: true },
      { id: "imageField", label: "Image field", placeholder: "mainImage", optional: true },
      { id: "postUrl", label: "Post address", placeholder: "https://example.com/blog/{slug}", optional: true },
    ],
  },
  {
    id: "strapi",
    label: "Strapi",
    help: "In Strapi, make a Full access token under Settings → API Tokens. Paste it with your Strapi address and the collection's plural API ID.",
    fields: [
      { id: "baseUrl", label: "Strapi address", placeholder: "https://cms.example.com" },
      { id: "token", label: "API token", placeholder: "", secret: true },
      { id: "collection", label: "Collection plural API ID", placeholder: "articles" },
      { id: "titleField", label: "Title field", placeholder: "title", optional: true },
      { id: "bodyField", label: "Body field", placeholder: "content", optional: true },
      { id: "slugField", label: "Slug field", placeholder: "slug", optional: true },
      { id: "descriptionField", label: "Description fields", placeholder: "description, seo.metaDescription", optional: true },
      { id: "imageField", label: "Image field", placeholder: "cover", optional: true },
      { id: "postUrl", label: "Post address", placeholder: "https://example.com/blog/{slug}", optional: true },
    ],
  },
  {
    id: "webhook",
    label: "Webhook",
    help: "Arrowsterr sends each article to your site's address as JSON. Add a secret to check the X-Arrowsterr-Signature header.",
    fields: [
      { id: "url", label: "Your site's address", placeholder: "https://yoursite.com/api/articles" },
      { id: "secret", label: "Signing secret", placeholder: "", secret: true, optional: true },
    ],
  },
];

export type PublishInput = { title: string; html: string; slug: string; description: string; image: string; schema: string; live: boolean };
/**
 * Where a draft was sent. For WordPress, a mirror of doc_publications (051_wp_sync.sql) as last synced:
 * status is the post's WordPress status, deleted is true when it was deleted or trashed there.
 */
export type Published = { connectionId: string; kind: CmsKind; id: string; url: string | null; live: boolean; at: string; status?: string; deleted?: boolean; scheduledFor?: string };
