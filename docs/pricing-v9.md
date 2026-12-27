# Pricing v9

Built December 2026. Replaces the prices and the cards in `docs/pricing-v8.md`. Unit costs are the same as v8: one prompt tracked for a month ~$0.27, one task ~$0.005 and each plan's other costs ~$2 on Starter, ~$6 on Pro, ~$18 on Agency.

What changed from v8:

- **The plans are sold by articles.** People come for customers, so each card leads with articles a month, auto-publishing and a revenue-driven content strategy. AI search is one row at the end of the card.
- **Starter is $39 with 10 articles a month.** It was $29 with 1,200 tasks. It now has 2,500 tasks: 2,000 for 10 articles, and 500 for backlinks, keywords and the 60+ skills.
- **No more toolset boxes.** Every plan has everything, at one price. The $19 one-toolset Starter is gone, because it had the AI Writer and would undercut the $39 plan.
- **The tasks stepper is now an articles stepper.** One step is still 1,000 tasks for $10 a month, shown as 5 more articles. The words "10 articles a month" are underlined, and a click shows the tasks behind them.
- **Pro goes from 20 articles to 30, still at $89.** It has 6,000 tasks, up from 4,000. Starter with two article steps gives 20 articles for $59, so Pro had to give clearly more.
- Agency keeps its price and limits. The Pro and Agency cards say "Up to 30" and "Up to 60 articles a month", because that takes every task they have.

## The plans

| | Starter | Pro | Agency | Enterprise |
|---|---|---|---|---|
| Monthly | **$39** | **$89** | **$249** | from $1,500 |
| Yearly, a month (15% off) | $33 | $76 | $212 | custom |
| Articles a month | 10 | up to 30 | up to 60 | 150+ (counted) |
| Tasks a month | 2,500 | 6,000 | 12,000 | 50,000+ |
| Prompts tracked in AI search | 25 | 75 | 200 | 1,500+ |
| Brands | 2 | 5 | 25 | Unlimited |
| Seats | 2 | 5 | 15 | Unlimited |

Everything else in the v8 table is the same.

## Margins at full use

| Plan | Monthly | Yearly | Prompts | Tasks | Cost | Monthly margin | Yearly margin |
|---|---|---|---|---|---|---|---|
| Starter | $39 | $33 | 25 | 2,500 | $21.25 | 46% | 36% |
| Pro | $89 | $76 | 75 | 6,000 | $56.25 | 37% | 26% |
| Agency | $249 | $212 | 200 | 12,000 | $132.00 | 47% | 38% |

## Stripe

Lookup keys, made by `npm run stripe:setup` and never by the app:

- Plans: `arrowsterr_v9_{plan}_{interval}`. There is no mix in the key any more.
- Extra tasks and extra prompts: `arrowsterr_v9_tasks_{interval}` and `arrowsterr_v9_prompts_{interval}`, at the v8 amounts.

Run `npm run stripe:setup` before the new app goes live. Until then, checkout answers "Stripe has no price arrowsterr_v9_...". Making the prices early changes nothing for anyone.

Checkout takes `{ plan, interval, tasks, prompts }` (steps).

## Moving to it

Anyone on a v8 price keeps its price, its limits and the toolset they ticked (`extras.limitsFrom = "v8"`, set by the webhook from the price's version; `PLANS_V8`, `VIS_TASKS_V8`). v7 and v5 prices work as before. Picking anything on the Billing page moves them to v9, and Billing says so.
