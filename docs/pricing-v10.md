# Pricing v10

Built December 2026. Replaces the prices and the cards in `docs/pricing-v9.md`. Unit costs are the same as v8: one prompt tracked for a month ~$0.27, one task ~$0.005 and each plan's other costs ~$2 on Starter, ~$6 on Pro, ~$14 on Agency (it was ~$18 with 30 on-demand checks a day; it now has 15).

What changed from v9:

- **The plans are sold by usage: 1x, 3x and 5x.** 1x is 2,000 tasks a month (`USAGE_TASKS`, `PLAN_USAGE`). Article counts are gone from the cards. The usage tooltip says how many articles the tasks can write.
- **New prices.** Pro goes from $89 to $59 and Agency from $249 to $99. Starter stays $39.
- **Members and connected sites are smaller**: 1 and 1, 3 and 3, 5 and 10. In the code they're still seats and brands.
- **Every card lists every feature**, with the ones a plan doesn't have greyed out. "Everything in Starter, plus" is gone.
- **One press of + adds 1x usage** for $20 a month. It's sold as two of the 1,000-task steps, so the add-on prices in Stripe didn't change.
- The prompts stepper moved into the AI visibility tooltip.

## The plans

| | Starter | Pro | Agency | Enterprise |
|---|---|---|---|---|
| Monthly | **$39** | **$59** | **$99** | from $1,500 |
| Yearly, a month (15% off) | $33 | $50 | $84 | custom |
| Usage | 1x | 3x | 5x | 25x+ |
| Tasks a month | 2,000 | 6,000 | 10,000 | 50,000+ |
| Articles, if every task goes to writing | 10 | 30 | 50 | 150+ (counted) |
| Connected sites (brands) | 1 | 3 | 10 | Unlimited |
| Members (seats) | 1 | 3 | 5 | Unlimited |
| Prompts tracked in AI search | 25 | 50 | 75 | 1,500+ |
| On-demand checks a day | 3 | 10 | 15 | 500 |

Everything else in the v8 table is the same.

## Margins at full use

These are the worst case: every task and every prompt used, every month.

| Plan | Monthly | Yearly | Prompts | Tasks | Cost | Monthly margin | Yearly margin |
|---|---|---|---|---|---|---|---|
| Starter | $39 | $33 | 25 | 2,000 | $18.75 | 52% | 43% |
| Pro | $59 | $50 | 50 | 6,000 | $49.50 | 16% | 1% |
| Agency | $99 | $84 | 75 | 10,000 | $84.25 | 15% | 0% |

Prompts don't follow the 1x, 3x, 5x. At 75 and 125, Pro and Agency would lose money on yearly plans at full use.

## Stripe

Lookup keys, made by `npm run stripe:setup` and never by the app:

- Plans: `arrowsterr_v10_{plan}_{interval}`.
- Extra tasks and extra prompts stay on the v9 prices (`ADDON_VERSION`): `arrowsterr_v9_tasks_{interval}` and `arrowsterr_v9_prompts_{interval}`.

The v10 prices must exist before the new app goes live. Until then, checkout answers "Stripe has no price arrowsterr_v10_...". Making them early changes nothing for anyone.

## Moving to it

Anyone on a v9 price keeps its price and its limits (`extras.limitsFrom = "v9"`, `PLANS_V9`). v8, v7 and v5 prices work as before. Picking anything on the Billing page moves them to v10, and Billing says so.
