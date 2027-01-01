# Money flows: modules and test plan

Every place where a customer's money or bought tasks move, and what to check when you change one. It covers what customers pay Arrowsterr. Product prices in AI Shopping belong to the customer's own store, so they aren't here.

## Modules

| Flow | Files | What it does |
|---|---|---|
| Plans and prices | `src/lib/plans.ts`, `scripts/stripe-setup.mjs` | Prices, limits, add-on steps, task packs, task costs, older price versions, billing months |
| Stripe client | `src/lib/stripe.ts` | API calls, price lookup, webhook signatures |
| Buy or change a plan | `api/billing/checkout` | Opens Checkout, or changes the live subscription |
| Task packs | `api/billing/pack`, `add_task_pack` (`supabase/022_tasks.sql`) | One-time payment, then credits |
| Billing portal | `api/billing/portal` | Card, invoices and canceling, on Stripe's page |
| Toolset switch | `api/billing/track` | v5 Starter's one toolset, once a month |
| Webhook | `api/billing/webhook`, `src/lib/billing.ts` | Writes the Stripe subscription to the workspace |
| Billing emails | `src/lib/billingEmails.ts`, `src/lib/nudges.ts` | Card failed, plan ending, welcome back, trial ending |
| What a plan opens | `src/lib/entitlements.ts`, `src/lib/locked.ts` | Read-only, toolsets, taking tasks and handing them back |
| Task counting | `src/lib/brandTasks.ts`, `supabase/015_billing.sql`, `022_tasks.sql`, `121_brand_separation.sql` | The month's tasks, pack credits, each brand's own limit |
| Creator program | `src/lib/creators.ts`, `src/lib/referral.ts`, `supabase/125_creators.sql` ([creators.md](creators.md)) | What we owe the creators who send customers |
| Our own costs | `src/lib/meter.ts`, `cost_ledger` | What each action cost us, and automatic refunds of tasks |
| Articles | `src/lib/writerDraft.ts`, `src/lib/writerServer.ts`, `supabase/088_writer_workspace_quota.sql` | 200 tasks an article, or a count on older plans |
| Paid work outside routes | `src/lib/plays.ts`, `src/lib/shopRunsServer.ts`, `src/lib/zippieTasksServer.ts`, `src/lib/zippieResearch.ts`, `src/lib/zippieStore.ts`, `src/lib/zippieWriter.ts`, `src/lib/pageRefreshServer.ts`, `src/lib/visuals/add.ts`, `src/lib/mcp/` | Takes tasks in jobs, chats and MCP |
| Free tools | `src/lib/freeLimits.ts`, `src/lib/freeResearch.ts` | Caps on what visitors can make us spend |
| Screens | `BillingPage.tsx`, `PlanGrid.tsx`, `PricingPage.tsx`, `src/lib/planPick.ts` | Prices shown, plan picked before signing up |
| Database locks | `supabase/002_daily_runs_and_limits.sql`, `018_one_trial.sql`, `030_trial_7_days.sql` | Members can't edit plan columns, one trial a person |

## Test plan

"Fixed" means the case failed before December 28, 2026 and has a test now. Tests are in `tests/moneyFlows.test.ts` unless another file is named.

### Buying and changing a plan

| Case | Expected | Status |
|---|---|---|
| Stripe is down while a paying customer changes plan | An error, never a second subscription | Fixed |
| Paid, but the webhook hasn't landed, and they click again | The plan is saved, nothing is sold twice | Fixed |
| Two Checkout tabs open one after the other | The older one is closed | Fixed |
| Two clicks at the very same moment | Both can open a Checkout | Open, very small window |
| Subscription is `unpaid` | A new Checkout opens | Fixed |
| Subscription is gone from Stripe | A new Checkout opens | Covered |
| Not an admin, a plan not sold by card, odd quantities | Refused before Stripe is called | Covered |
| Drop an add-on, switch to yearly | Item removed, every item moves to yearly | Covered |
| Scheduled downgrade or planned cancel, then pick a plan | Both are cleared | Covered |
| Plan picked in the trial, or in its last 48 hours | Free days are kept | Covered (`trialCheckout.test.ts`) |
| Upgrade with a card that's declined | See "Decisions" | Open |

### Webhook

| Case | Expected | Status |
|---|---|---|
| Forged, unsigned or old | 400, nothing written | Covered |
| Sent twice, or the database fails halfway | Done once, retried until saved | Covered (`billingWebhook.test.ts`) |
| First payment never completes | The trial or older plan is untouched | Fixed |
| Old subscription changes while Stripe can't be read | Retried, the current plan stays | Fixed |
| Old subscription ends | The current plan stays | Covered |
| Add-on price moved to a new amount | Extra tasks are kept and never added twice | Fixed |
| A price that isn't ours | Plan and extras stay | Covered |
| "Welcome back" before the payment | Waits for it | Fixed |

### Task packs

| Case | Expected | Status |
|---|---|---|
| Bank debit that clears days later | Tasks added when it clears | Fixed, needs the new webhook event |
| Same payment reported 20 times at once | Credited once | Checked by hand on Postgres 16 |
| Read-only workspace | Not sold a pack | Fixed |
| Pack refunded or disputed in Stripe | See "Decisions" | Open |

### Creator program

Tests are in `tests/creators.test.ts`. The database rules were checked by hand on Postgres 16.

| Case | Expected | Status |
|---|---|---|
| Same invoice reported twice | One row | Covered |
| Add-ons, tax and discounts on the invoice | The share is of the plan's own price after discounts | Covered |
| A smaller plan mid-month | A minus row for the credit | Covered |
| A payment after the first year | Nothing added | Covered |
| Refunded in part, in full, or disputed within 30 days | The share shrinks, or is void | Covered |
| Stripe is down when the 30 days are up | Stays on hold, tried again an hour later | Covered |
| Refund or dispute after the 30 days | The creator keeps it | By design |

### Taking and handing back tasks

| Case | Expected | Status |
|---|---|---|
| Route hands tasks back, then fails | Handed back once | Fixed |
| Saved result, failed route, paid result | Back, back, kept | Covered |
| 40 requests at once with room for 25 | Exactly 25 pass, credits never go below 0 | Checked by hand on Postgres 16 |
| Article draft can't be saved | 200 tasks come back | Fixed (`writer.test.ts`) |
| Automation's Ask step fails | Tasks come back | Fixed |
| Website fixes can't be saved (`plays.ts`) | Tasks come back | Fixed |
| AI Shopping's daily sample runs again after a failure | Its tasks are taken once | Covered |
| Too few tasks for a shopping sample or deep check | Nothing runs and nothing is taken | Covered |

### Prices and limits

Older price versions, yearly totals, short months, downgrades and the Free plan are in `plans.test.ts`, `locked.test.ts`, `planPick.test.ts` and `freeLimits.test.ts`.

## By hand, in Stripe test mode

The tests use a stand-in for Stripe, so run these before a billing release:

1. Buy Pro with `4242 4242 4242 4242`, then add 1x usage and switch to yearly. Check that each invoice matches the card's price.
2. Open Checkout in two tabs. The first should say it has expired.
3. Start Checkout with a card that needs 3D Secure and fail it. The trial should keep running.
4. Buy a task pack with a delayed bank debit, and check the tasks arrive when it clears.
5. Cancel in the portal, then pick a plan again. Check that Stripe no longer shows an end date.

## Decisions

- **Declined upgrades.** Stripe's default gives the bigger plan at once and marks the workspace `past_due` when the card fails, so it can be used while Stripe retries. `payment_behavior` can stop that, but the strictest setting also blocks cards that need 3D Secure.
- **Refunded packs.** Refunding a pack in Stripe doesn't take its tasks back.
- **Monthly to yearly and back.** Each switch starts a new billing month, so the month's tasks start again.
