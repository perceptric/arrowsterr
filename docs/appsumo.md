# AppSumo: lifetime plans

Six plans that people buy once on AppSumo and keep. They're hidden: the pricing page, checkout and the plan cards never show them. This page covers how they work, how to switch them on, and how to help a customer.

## The tiers

They live in `src/lib/plans.ts` as `lifetime1` to `lifetime6`.

| | Tier 1 | Tier 2 | Tier 3 | Tier 4 | Tier 5 | Tier 6 |
|---|---|---|---|---|---|---|
| Price, once | $59 | $149 | $299 | $549 | $859 | $1,349 |
| Sites | 1 | 2 | 5 | 10 | 15 | 25 |
| Seats | 1 | 3 | 6 | 10 | 20 | 30 |
| Prompts, checked weekly | 10 | 25 | 60 | 120 | 240 | 400 |
| Tasks a month | 400 | 1,000 | 2,000 | 4,000 | 6,000 | 8,000 |
| Articles those tasks cover | 2 | 5 | 10 | 20 | 30 | 40 |
| AI tools | ChatGPT | pick 3 | pick 3 | pick 3 | pick 3 | pick 3 |
| Tracked visits a month | 25,000 | 50,000 | 100,000 | 250,000 | 500,000 | 1,000,000 |

Every tier has white-label reports, the MCP server, the AI Writer, a year of history and 10 competitors per site. None has Slack, Teams or Discord alerts, Zapier or the API. Tasks reset each month on the day the license was activated, and unused ones don't roll over. Customers can still buy task packs.

## What happens when someone buys

1. AppSumo sends `purchase`, then `activate`, to `/api/appsumo/webhook`. We check the signature and save the license in `appsumo_licenses` (`supabase/124_appsumo.sql`).
2. AppSumo sends the buyer to `/appsumo` with a one-time code. We trade it for their license key and keep a signed claim in their browser for a day.
3. They sign in or create an account, pick a workspace, and the license goes on it. A workspace that already pays can't be picked.

| Later | What we do |
|---|---|
| They change tier | AppSumo makes a new license key. The workspace moves to it, and keeps its data and reset day. |
| They move down | Sites and prompts past the new limits are paused, never deleted. |
| They get a refund | The workspace goes read-only and keeps its data. They can pick a monthly plan. |
| A monthly plan ends on a workspace that has a license | It goes back to the lifetime plan. |

## Switching it on

Do these in order. AppSumo checks each address when you save it, so the app has to be live first.

1. Deploy, so the two addresses below answer. The database file runs on its own.
2. In AppSumo's Partner Portal, copy the private key and put it on the server as `APPSUMO_PRIVATE_KEY`. Keep it out of chats and documents, because anyone who has it can make licenses.
3. Restart the app, then save these in the portal:
   - Webhook URL: `https://app.arrowsterr.com/api/appsumo/webhook`
   - OAuth redirect URL: `https://app.arrowsterr.com/appsumo`
4. AppSumo then shows a client ID and client secret. Put them on the server as `APPSUMO_CLIENT_ID` and `APPSUMO_CLIENT_SECRET`, and restart again.
5. Name the plans `Lifetime Tier 1` to `Lifetime Tier 6` in the listing. We read the number from the name first, since AppSumo may give the same tier number another meaning after a deal changes.
6. Run AppSumo's licensing tests before the listing goes live.

`APP_URL` must be `https://app.arrowsterr.com`, because AppSumo compares the redirect URL letter by letter.

## Helping a customer

AppSumo knows the license key and we know the account, so ask for the key and look it up in Supabase's SQL Editor:

```sql
select * from appsumo_customers where license_key = 'THE-KEY';
```

It shows the tier, whether the license is on, the workspace, and the email that activated it. `workspace_id` is empty when nobody has activated it yet. In that case, ask them to open Arrowsterr from their AppSumo products page.
