// Events Arrowsterr sends to webhooks (Zapier and custom tools), shared by the server, the settings page and the docs.

export const EVENTS = {
  "daily.result": "Every day, after a brand's AI answers are checked: its visibility and the change since the last check.",
  "visibility.alert": "When a brand's AI visibility moves by your alert size, or a competitor overtakes it.",
  "brief.ready": "When a content brief is ready.",
  "post.published": "When a draft is published live to a CMS.",
  "draft.created": "When a draft is added from outside the app: your own AI through MCP, the API, a file, a Google Doc, a Drive folder or a live page.",
  "draft.updated": "When a draft is updated from outside the app, including a Drive folder sync.",
  "shopping.alert": "When AI Shopping finds your store at the wrong price, a price under your floor, an out-of-stock product, a new reseller, or a real drop in product share.",
} as const;
export type EventName = keyof typeof EVENTS;

export const SAMPLES: Record<EventName, Record<string, unknown>> = {
  "daily.result": { event: "daily.result", brand: { id: "b_123", name: "Acme", domain: "acme.com" }, day: "2026-10-10", visibility: 46, previous: 41, change: 5, competitors: [{ name: "Competitor A", visibility: 38 }, { name: "Competitor B", visibility: 27 }] },
  "visibility.alert": { event: "visibility.alert", brand: { id: "b_123", name: "Acme", domain: "acme.com" }, day: "2026-10-10", visibility: 34, previous: 41, change: -7, reasons: ["AI visibility fell 7 points", "Competitor A overtook you"] },
  "brief.ready": { event: "brief.ready", brand: { id: "b_123", name: "Acme", domain: "acme.com" }, keyword: "best crm for startups", item_id: "c_123", url: "https://app.arrowsterr.com/content-plan?item=c_123" },
  "post.published": { event: "post.published", brand: { id: "b_123", name: "Acme", domain: "acme.com" }, title: "Best CRM for startups", url: "https://acme.com/blog/best-crm-for-startups", cms: "wordpress" },
  "draft.created": { event: "draft.created", draft: { id: "d_123", title: "Best CRM for startups", keyword: "best crm for startups", status: "Draft", words: 1840, brand_id: "b_123", source: "mcp", external_id: "notes/best-crm.md", source_url: null, published_url: null, updated_at: "2026-10-10T09:00:00.000Z", app_url: "https://app.arrowsterr.com/content-plan?item=c_123&brand=b_123" } },
  "draft.updated": { event: "draft.updated", draft: { id: "d_123", title: "Best CRM for startups", keyword: "best crm for startups", status: "Draft", words: 2105, brand_id: "b_123", source: "drive", external_id: "drive:1AbC", source_url: "https://docs.google.com/document/d/1AbC/edit", published_url: null, updated_at: "2026-10-11T09:00:00.000Z", app_url: "https://app.arrowsterr.com/content-plan?item=c_123&brand=b_123" } },
  "shopping.alert": { event: "shopping.alert", brand: { id: "b_123", name: "Acme", domain: "acme.com" }, day: "2026-10-10", reasons: ["Glide 3 shows $129 from your store on ChatGPT, not your catalog price"] },
};

export const DEFAULT_ALERT_POINTS = 5;
export const ALERT_POINTS = [3, 5, 10, 15];
export const SLACK_HOOK = /^https:\/\/hooks\.slack\.com\/services\/\S+$/;
/** A Teams Workflows webhook (Power Automate), or an older Office 365 connector address. */
export const TEAMS_HOOK = /^https:\/\/[\w.-]+\.(logic\.azure\.com|powerplatform\.com|webhook\.office\.com)(:443)?\/\S+$/;
export const DISCORD_HOOK = /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/;

/**
 * Where a brand's alert goes and how big a move sends it: the brand's own Slack, Teams and Discord channels and alert
 * size, each falling back to the workspace's (brand_settings, then integrations).
 */
export function alertTarget(
  brand: { slack_channel?: string | null; teams_webhook?: string | null; discord_webhook?: string | null; alert_points?: number | null } | null,
  ws: { slack_webhook?: string | null; teams_webhook?: string | null; discord_webhook?: string | null; alert_points?: number | null } | null,
) {
  return {
    slack: brand?.slack_channel || ws?.slack_webhook || null,
    teams: brand?.teams_webhook || ws?.teams_webhook || null,
    discord: brand?.discord_webhook || ws?.discord_webhook || null,
    points: brand?.alert_points ?? ws?.alert_points ?? DEFAULT_ALERT_POINTS,
  };
}
