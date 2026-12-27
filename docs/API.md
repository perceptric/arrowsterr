# Arrowsterr API, webhooks and Zapier

Pro and up. Create a key in **Settings → Workspace & members → Integrations → API keys**.
Send it in the `X-API-Key` header (or `Authorization: Bearer <key>`). Base URL: `https://app.arrowsterr.com/api/v1`.

## Endpoints

| Method | Path | Returns |
|---|---|---|
| GET | `/me` | The workspace the key belongs to. Use it to test a connection. |
| GET | `/brands` | Brands: `id`, `name`, `domain`. |
| GET | `/visibility?brand_id=…&days=30` | AI visibility by day, with the top competitors and the AIs checked that day. |
| GET | `/visibility/models?brand_id=…&days=30` | Visibility for each AI model. `models`: totals for the period. `days`: one row per day and model. Each row has `answers`, `mentions`, `visibility`, `position` and `sentiment`. |
| GET | `/competitors?brand_id=…&days=30&limit=15` | Every brand AI names next to this one over the period, most visible first: `name`, `you`, `mentions`, `visibility`, `position`, `sentiment`. The brand itself is always in the list. `limit` goes up to 50. |
| GET | `/prompts?brand_id=…` | Tracked prompts and topics. `rows` has one `{ topic, prompt }` per prompt, with loose prompts under "Other prompts". |
| GET | `/topic-bank?brand_id=…` | Topic Bank keywords: volume, difficulty, intent, stage, CPC, theme, job. |
| GET | `/calendar?brand_id=…` | Content plan items with status, due date, brief status and live URL. A `review` status is shown as Ready. |
| GET | `/drafts?brand_id=…&limit=50&since=…&source=…` | Drafts, newest change first: `id`, `title`, `keyword`, `status`, `words`, `brand_id`, `source`, `external_id`, `published_url`, `app_url`. `since` is an ISO time; `source` is `mcp`, `api`, `upload`, `gdoc`, `drive` or `url`. |
| POST | `/drafts` | Add a draft: `{ "brand_id", "markdown" (or "html"), "title"?, "keyword"?, "external_id"?, "meta_title"?, "meta_description"?, "slug"? }`. With an `external_id` that's already there it updates that draft (200) instead of adding one (201). Needs SEO Research. |
| GET | `/drafts/{id}?format=markdown` | One draft by its id or `external_id` (URL-encoded), with its text as `markdown`, `html` or `both`, and its meta. |
| PATCH | `/drafts/{id}` | Replace what you send: `markdown` or `html`, `title`, `meta_title`, `meta_description`, `slug`. The old text stays in the draft's version history. |
| GET | `/drafts/{id}/score` | A 0 to 100 score, words against the brief's target, the brief's sections and terms it covers or misses, layout slips (`layout`) and `fixes`. |
| GET | `/drafts/{id}/brief` | The brief for the draft's Content Plan piece, as JSON and Markdown. `brief` is null before there is one. |
| POST | `/drafts/{id}/publish` | Send the draft to the brand's connected site: `{ "live": true }` publishes it, the default sends it as a draft there. |
| GET | `/webhooks` | Webhook subscriptions and the list of events. |
| POST | `/webhooks` | Subscribe: `{ "url": "https://…", "event": "daily.result" }` (or `"*"` for all). Returns `{ id }`. |
| DELETE | `/webhooks/{id}` | Stop a subscription. |
| GET | `/samples/{event}` | A sample of an event, as a list of one. |

Example:

```bash
curl https://app.arrowsterr.com/api/v1/brands -H "X-API-Key: aw_live_…"
```

Push a draft from a script (see [drafts-api.md](drafts-api.md)):

```bash
curl https://app.arrowsterr.com/api/v1/drafts -H "X-API-Key: aw_live_…" -H "Content-Type: application/json" -d '{"brand_id":"…","external_id":"posts/best-crm.md","markdown":"# Best CRM for startups\n\n…"}'
```

## Brand keys

A brand key (`aw_brand_…`) is made through the partner API below. It works on the MCP server and on `/brands`, `/visibility`, `/visibility/models`, `/competitors`, `/prompts`, `/topic-bank` and `/calendar`, and sees only its one brand: any other brand id, name or domain is "not found", and `brand_id` can be left out. `/me`, `/drafts`, `/webhooks` and `/samples` cover the whole workspace, so they answer 403 to a brand key. On the MCP server, a brand key's draft tools reach only its own brand's drafts.

On the MCP server a brand key can also call `domain_overview` for any website (like `katalon.com`): its Google traffic, ranked keywords, positions, last 12 months and best keywords. It reads public Google data only, uses the brand's country, and takes 10 tasks from the partner's workspace (counted in the brand's `usage`), or none when the site was looked up in the last 30 days.

## Partner API

For partners that sell Arrowsterr inside their own product (Morning Telos first). A partner makes one brand per customer, then gives that customer's AI agents a brand key.

- **Turn it on (us, by hand):** in Supabase → SQL Editor, `update public.workspaces set extras = extras || '{"partner": true}'::jsonb where id = '<workspace id>';` The workspace needs a plan with the API and MCP (Pro and up). A partner workspace has no brand cap; prompts still count against the plan (raise them with `extras.prompts`).
- **Partner key:** the workspace owner clicks **Create partner key** in Settings → Workspace & members → Integrations → API keys. It starts with `aw_partner_` and is shown once.
- **Auth:** `Authorization: Bearer aw_partner_…`. Base URL: `https://app.arrowsterr.com/api/partner`. Up to 120 calls a minute per key.
- **Which brands:** any brand in the partner's workspace that a partner key made. Brands made in the app answer 403, brands in other workspaces 404.

| Method | Path | Body / answer |
|---|---|---|
| POST | `/brands` | `{ name, domain, external_id }` → `201 { id, name, domain, external_id }`. The same `external_id` again → `200` with that brand. A domain another brand in the workspace tracks → `409`. |
| GET | `/brands/{id}` | `{ id, name, domain, external_id, status, prompts, last_checked_at }`. `status` is `tracking` or `no_prompts`. |
| DELETE | `/brands/{id}` | `204`. Revokes its brand keys, then deletes the brand and its data. |
| POST | `/brands/{id}/keys` | `201 { key, prefix }`. The `aw_brand_…` key is shown once. Up to 20 at once per brand. |
| DELETE | `/brands/{id}/keys` | `204`. Revokes every brand key of the brand. |
| GET | `/brands/{id}/usage?month=YYYY-MM` | `{ brand_id, external_id, month, tasks, checks, answers, prompts }`. `tasks`: tasks its brand keys used on the MCP server. `checks`: AI visibility checks run. `answers`: AI answers read. Daily checks never cost tasks. |
| GET | `/integrations` | `{ integrations: [{ id, name }] }`: the apps a brand's customer can connect. Today only `cloudflare` (AI crawler data for `get_ai_crawlers`), and none when the server has no Composio key. |
| POST | `/brands/{id}/connect/start` | `{ integration, return_url }` → `{ url }`, the sign-in link to send the customer to. It works once, for 30 minutes. `422 unknown_integration`, `422 bad_return_url`. |

Errors are `{ "error": { "code", "message" } }`: 401 (no key or a bad key), 403 (not a partner, or not your brand), 404, 409, 422 (bad input), 429 (too many calls), 503 (try again).

### Connect an app

Some data needs the customer's own account: AI crawler data (`get_ai_crawlers`) reads the site's Cloudflare. The customer connects it from the partner's app, never on an Arrowsterr page:

1. Call `POST /brands/{id}/connect/start` with `{ "integration": "cloudflare", "return_url": "https://chat.morningtelos.com/apps/done" }`. `return_url` must be `https` on a host we allow for the partner (`PARTNER_RETURN_HOSTS` on our server).
2. Send the customer to the `url` you get back. They sign in with the provider. The connection belongs to that one brand, never to the workspace or another brand.
3. They come back to `return_url` with `?aw_status=connected&integration=cloudflare`, or `?aw_status=error&integration=cloudflare&reason=<code>`. Reasons: `expired` (over 30 minutes), `used` (the link was used before), `denied` (they said no), `not_connected` (no working connection came back), `brand_gone` (the brand was deleted), `provider_error`. Ask for a new link to try again.

Deleting a brand removes its connected apps too.

### What a brand key's customer sees

Brand keys belong to a partner's customers, so nothing they see names Arrowsterr. On the MCP server, a brand key gets a neutral server name and instructions, tool descriptions without Arrowsterr's app or plugin, and errors in plain words: plan limits read "This account has used its allowance for this", never a plan name, an upgrade or a link. A 401 for a brand key has no sign-in challenge. Brands made through the partner API never get Arrowsterr emails: no alerts, weekly summaries, getting-started tips or scheduled reports. Webhooks, Slack, Teams and Discord alerts still go to the partner's own workspace settings.

## Events

Each webhook gets a JSON `POST` with `event` and the fields below. Answer `410 Gone` to unsubscribe.

| Event | When |
|---|---|
| `daily.result` | After each brand's daily check: `visibility`, `previous`, `change`, `competitors`. |
| `visibility.alert` | Visibility moved by the workspace's alert size, or a competitor overtook the brand. Adds `reasons`. |
| `brief.ready` | A content brief is ready: `brand`, `keyword`, `item_id`, `url`. |
| `post.published` | A draft was published live: `brand` (`id`, `name`, `domain`), `title`, `url`, `cms`. |
| `draft.created` | A draft came in from outside the app (MCP, the API, a file, a Google Doc, a Drive folder or a page): `draft`, as `/drafts` lists it. |
| `draft.updated` | A draft was updated from outside the app, including a Drive folder sync: `draft`. |
| `shopping.alert` | AI Shopping found a wrong price, a price under your floor, a product out of stock, a new reseller or a drop in product share. Adds `reasons`. |

Visibility is a percent from 0 to 100. Mentions is how many AI answers named the brand. Position is the brand's average spot in the list an answer names (1 is best). Sentiment is 0 to 100.

Visibility compares only the AIs checked on both days, since Claude and Perplexity are checked weekly.

## Setting up the Zapier app (one time, for Arrowsterr)

In the [Zapier Developer Platform](https://developer.zapier.com), create an integration named Arrowsterr:

1. **Authentication**: API Key. One field, `api_key`. Add it to every request as the `X-API-Key` header.
   Test: `GET https://app.arrowsterr.com/api/v1/me`. Connection label: `{{bundle.inputData.workspace.name}}`.
2. **Triggers** (one per event: Daily result, Visibility alert, Brief ready, Post published). Type: REST Hook.
   - Subscribe: `POST /api/v1/webhooks` with body `{ "url": "{{bundle.targetUrl}}", "event": "daily.result" }`.
   - Unsubscribe: `DELETE /api/v1/webhooks/{{bundle.subscribeData.id}}`.
   - Perform list (sample): `GET /api/v1/samples/daily.result`.
3. **Searches** (optional): Find brand (`GET /brands`), Get visibility (`GET /visibility`).

Until the app is public, share its invite link with customers so they can use it.

## Other connectors

These live in `integrations/`. Each folder has a README with install steps.

| Folder | What it is |
|---|---|
| `integrations/looker-studio` | Looker Studio community connector: visibility over time, by AI model, competitors and prompts. |
| `integrations/n8n-nodes-arrowsterr` | n8n community node with an action node for every endpoint and a trigger for events. |
| `integrations/make` | Make custom app: a connection, modules for every endpoint and an instant trigger. |
| `integrations/google-sheets` | Arrowsterr for Sheets: a menu that fills tabs, plus a weekly refresh. |
