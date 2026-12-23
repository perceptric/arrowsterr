# Email flows that show people everything Arrowsterr does

Today's emails stop teaching after the first few days. A new workspace hears about prompts, its first answers and the Content Plan, and a paying customer hears nothing after day 3, so most people never meet Zippie, the Writer, Publishing, Reports, Search Console or AI Shopping. This plan maps every email to the step of the journey it helps, triggers each one on what the workspace hasn't done yet, and skips it the moment they do.

Written December 20, 2026. **Phase 1 is built** (section 8); the rest is a plan. Feature facts come from `src/lib/plans.ts`, `src/lib/nurturePlan.ts` and the tables named in each row. The look and voice are the ones already in `docs/emails.md` and `CLAUDE.md`.

---

## 1. Where we start

| What | Today | Why it matters |
|---|---|---|
| Trial | 7 days, no card (`030_trial_7_days.sql`). Ends read-only, with no move to Free | The nurture steps still assume a 14-day life (day 5 Content Plan, day 14 upgrade) |
| Getting-started steps | 9 steps in `pickStep`; paying plans stop after the third | A customer who pays on day 2 gets one or two emails and then only the Monday summary |
| Upgrade and help (day 14) | Fire only on the Free plan, which is no longer sold | New workspaces can't reach them. They only help the few left on Free |
| Features with a trigger | Brand, first answers, prompts, Content Plan | Drafts, Brand Voice, Publishing, Autopilot, Zippie, Skills, Research, Search Console, AI Shopping, Reports, alerts, team invites and MCP have no email at all |
| Team members | Only the workspace's maker gets nurture | People who accept an invite get nothing after the invite |
| Billing | Stripe's webhook handles `invoice.payment_failed` and cancellations, but Arrowsterr sends no email of its own | A failed card quietly turns a paying workspace read-only (check what Stripe sends today) |
| Preferences | `weekly`, `alerts`, `jobs`, `tips` in `notification_prefs` | There's nowhere to put milestones, a monthly recap or product news |
| Measurement | `email_log` records sends; PostHog isn't read server-side | We can't yet tell which email led someone to use a feature |

Two small fixes ride along with this plan: `docs/emails.md` said the trial "moves to Free" (it goes read-only), and the Content Plan email linked to `/opportunities`, an old address for Calendar. Calendar is where the Build button makes a plan, so the email now links to `/calendar`. Both are fixed in phase 1.

---

## 2. Rules every flow follows

- **One ask per email.** Each email teaches one feature and has one button, so the next step is never in doubt.
- **Triggered by what's missing.** Every email names the table or column that shows the feature is in use, and it's skipped once that's true. Nobody is taught a thing they already do.
- **Their own data first.** Show the brand's real numbers, competitors, prompts and pages before explaining the feature. A sample is the fallback, and it's labelled as one.
- **Only what their plan has.** An email never teaches a feature their plan or toolset (`extras.track`) lacks. Upsells are their own emails, with the price in the email.
- **A calm pace.** At most one email a day, three a week during the trial and two a week after it, counting every kind except account and security emails. Upsells come at most once every 14 days. Times stay 9:00 to 18:00 in the workspace's time zone.
- **Order matters.** Some features only make sense after others (section 4). An email waits until the one before it is done or skipped.
- **The look and voice we already have.** A Signal Blue hero with a Hairline and Zippie scene, the warm voice from `CLAUDE.md`, and never a lone digit as the big number: "one" in words, or a better number.
- **Every email can be turned off** with its own category (section 6), and Unsubscribe turns off only that category.

---

## 3. The journey, stage by stage

Each table lists the emails in the order they're tried. **New** marks an email we don't send today.

### 3.1 Trial, days 0 to 7: reach the first "aha" fast

A 7-day trial has room for about six emails, so the order below is a priority list. The picker sends the first one that's due and not done.

| Email | Sends when | Skipped once | Ask | Scene |
|---|---|---|---|---|
| Welcome | 15 minutes after the workspace is made | Always sent | Open your workspace | `welcome` |
| No brand yet | Day 1 to 4, no brand | `brands` row | Add your brand | `plug` |
| First look | First answers are in | Sent once | See every answer | `dish` |
| **New: Meet Zippie** | Day 2 to 5, answers are in, no Zippie chat | `ask_threads` row | Ask Zippie why AI picks your top competitor. The button opens `/home?ask=` with that question typed in | `relay` |
| Prompt ideas | Day 2 to 6, fewer than 10 prompts | 10 prompts | Add prompts | `query` |
| Content Plan (moved from day 5 to day 3) | Day 3 or later, no plan | `keyword_runs` row | Make my Content Plan, on Calendar | `format` |
| **New: See what your competitors rank for** | Day 3 or later, a brand exists, no Research lookup yet | `cost_ledger` keyword, domain, backlink or keyword gap row | Look up the top competitor's website. Each competitor on the brand links to `/research/domains?q=`, with Keyword research, Backlinks and Keyword gap below | `loupe` |
| **New: Your first draft** | A Content Plan exists, no draft yet. The trial has 3 drafts per brand | `writer_drafts` row | Write the top piece from your plan | `laptop` |
| 3 days left (exists, richer) | Day 4 | Sent once | Pick a plan. Adds "Still in your trial", a short list built from the same signals | `slow` |
| Trial ended (exists) | Up to 3 days after the trial ends | Sent once | Pick a plan | `vault` |

### 3.2 After the trial, unpaid: keep the door open

| Email | Sends when | Ask | Scene |
|---|---|---|---|
| **New: Your data is still here** | 14 days after the trial ended, still read-only | See what AI said about you this week. It shows one fresh number from the last run before the trial ended, labelled with its date | `vault` |
| **New: One last look** | 30 days after the trial ended | Pick a plan, or reply with what was missing. Replies go to support, and the answer feeds the product | `terrain` |

After that, nothing more unless they come back. A workspace that pays at any point leaves this stage at once.

### 3.3 Paying, weeks 1 to 8: the full product, one feature a week

This is the biggest gap today. Each paying workspace gets a short "get the full value" run, at most one email a week and two a week overall, picked by toolset. The order follows section 4.

**AI Visibility toolset (V)**

| Email | Sends when | Skipped once | Ask | Plans |
|---|---|---|---|---|
| **New: Your competitors, side by side** | Fewer than 3 competitors on the brand | 3 or more in `brands.profile.competitors` | Add competitors and open their battle cards | All |
| **New: The sites AI trusts** | Answers are in | Sent once | See the sources behind your answers, then run the cited-source outreach skill | All |
| **New: Connect Search Console** | No `brands.gsc_property` | Property set | Connect Search Console to see clicks next to AI answers | All |
| **New: Send a report without lifting a finger** | No `report_schedules` | Schedule exists | Schedule a monthly report for your team or client | Starter and up |
| **New: Get alerts where you work** | Pro and up, no Slack, Teams or Discord webhook | Webhook set | Connect Slack | Pro and up |
| **New: See your products in AI shopping** | `brands.profile.businessType` is a shop, `shop_on` is off | `shop_on` | Turn on AI Shopping | All |

**SEO Research toolset (S)**

| Email | Sends when | Skipped once | Ask | Plans |
|---|---|---|---|---|
| Content Plan (exists, now for paying plans too) | No `keyword_runs` | Plan made | Make my Content Plan | Starter and up |
| **New: Teach the writer your voice** | A plan exists, no voice yet | `brand_voices.distilled_at` | Add up to 5 pages you're proud of | Starter and up |
| **New: Your first draft** | Voice done or skipped, no draft | `writer_drafts` row | Write the top piece from your plan | Starter and up |
| **New: Publish in one click** | A draft is ready, no CMS connected | `cms_connections` row | Connect WordPress, Webflow, Framer, Shopify or another CMS | Starter and up |
| **New: Let Zippie keep the calendar full** | Two or more pieces published, Autopilot off | `sites.profile.autopilot.on` | Turn on Autopilot, stopping at the outline or the draft | Starter and up |
| **New: Find the searches worth writing for** | No keyword research yet | `cost_ledger` keyword research row | Look up a keyword from the plan, opened at `/research/keywords?q=` (`researchToolEmail`, `plot`) | Starter and up |
| **New: See what any website ranks for** | No domain research yet | `cost_ledger` domain research row | Look up the top competitor, opened at `/research/domains?q=` (`loupe`) | Starter and up |
| **New: See who links to your competitors** | No backlink research yet | `cost_ledger` backlink research row | Open Backlinks and look up a competitor (`branches`) | Starter and up |
| **New: Find the searches your competitors win** | No keyword gap run in 30 days | `cost_ledger` keyword gap row | Run a keyword gap against your top competitor (`sieve`) | Starter and up |

**Both toolsets**

| Email | Sends when | Skipped once | Ask | Plans |
|---|---|---|---|---|
| **New: Zippie has skills** | Has chatted with Zippie, never used a skill | A skill use (needs logging, section 6) | Try the visibility review skill | All |
| **New: Use Arrowsterr inside ChatGPT or Claude** | No `oauth_clients` or `api_keys` use | First MCP call | Connect the Arrowsterr app | Starter and up |
| **New: Bring your team** | One member, plan has more seats | Second `workspace_members` row | Invite a teammate | Starter and up |

### 3.4 Milestones: moments worth celebrating

These are short and happy, and they're what makes the product feel alive. They need a new `milestones` category. Each one sends at most once per brand and stays out of the cap for upsells.

| Email | Sends when | Signal | Scene |
|---|---|---|---|
| **New: An AI named you for the first time** | A prompt that never named the brand names it today | `daily_metrics`, first `is_you` per prompt and engine | `dish`, Zippie happy |
| **New: You passed a competitor** | The brand's weekly visibility rises above a competitor's. The reverse alert exists for Pro and up; this good-news version goes to every plan | `weekOf()` in `visibility.ts` | `terrain` |
| **New: Your best week yet** | Weekly visibility hits the brand's highest so far, after four weeks of history | `daily_metrics` | `terrain` |
| **New: Your first piece is live** | First `calendar_items.published_at` | Publishing | `format` |
| **New: Your page is working** | 28 days after publishing, Search Console shows clicks or an AI cites the page | Before-and-after data in Drafts | `dish` |

### 3.5 Every month: a recap that shows the whole product at work

**New: Your month in AI**, on the first weekday of the month, to every paying workspace (new `monthly` category):

- The month's visibility against last month, with the biggest win and the biggest loss.
- What Arrowsterr did for them: answers checked, drafts written, pages published, tasks used.
- One feature they haven't used yet, picked from section 3.3 by the same signals, so even the recap teaches something new.

### 3.6 Growing: when they outgrow the plan

At most one of these every 14 days, and only when the need is real.

| Email | Sends when | Offer |
|---|---|---|
| **New: You've filled your prompts** | `brands.prompts` at the plan's limit for 7 days | +25 prompts for $15 a month, or the next plan |
| Tasks at 80% (exists) | `usage_counters` | Task packs, which never expire |
| **New: More brands, one dashboard** | Brands at the plan's limit, or a second brand created on Starter | The next plan |
| **New: Reports with your logo** | Two or more report schedules, on Pro or below | Agency's white-label reports |
| **New: Alerts and the API** | Starter, seen in the last 7 days, 30 days or more after paying | Pro, for alerts, Slack and the API |

### 3.7 Keeping them: quiet, leaving or a card that failed

| Email | Sends when | What it does |
|---|---|---|
| While you were away (exists, now for paying plans too) | Not seen for 21 days, at most once every 90 | Their numbers and what changed |
| **New: Your card didn't go through** | `invoice.payment_failed` | Update the card. It says plainly what stops and when. An account email, so it always sends (check Stripe's own emails first, so we don't double up) |
| **New: Before you go** | `cancel_at` set | What they'll keep, the date it changes, and a reply-to-support line for feedback. No guilt |
| **New: Welcome back** | A read-only workspace pays again | What picks up again today, and the one feature they never tried |

### 3.8 New teammates

People who accept an invite (`workspace_invites.accepted_at`) get two emails of their own, by role:

| Role | Day 0 | Day 3 |
|---|---|---|
| Admin, Editor | What the workspace tracks, with its current numbers | The Content Plan Inbox and how to pick up a piece |
| Viewer | Where the reports and share links live | How to ask Zippie a question about the numbers |

### 3.9 What's new, once a month at most

**New: What's new in Arrowsterr** (new `updates` category, on by default, off in one click): one or two shipped features, each with a picture and a button that opens it in their workspace. It's only sent when something real shipped.

---

## 4. The order features build on

```
Brand → First answers → Prompts (10+) → Competitors (3+) → Sources
                    ↘ Zippie chat → Skills → MCP app
Content Plan → Brand Voice → First draft → CMS connected → Published → Autopilot
Search Console ↗ (feeds Drafts' before-and-after and "Your page is working")
Reports schedule → Slack alerts (Pro) → White-label (Agency)
```

An email waits for the step before it. For example, nobody hears about Autopilot before they've published, because it would be the wrong first step.

---

## 5. How it runs

- **One picker for everything.** `pickStep` grows into a priority list across all of section 3: each entry has a stage, a category, the signal that sends it, the signal that skips it, the plans and toolsets it's for, and the entry it waits on. The picker stays pure and tested, like `nurturePlan.ts` today.
- **One loader.** `nurture.ts` loads one snapshot per workspace (counts and dates from the tables in section 3) and hands it to the picker, so a run is a few queries per workspace.
- **Every send logged** in `email_log` as `<category>:<step>`, which also enforces the caps.
- **To members as well as makers.** Education goes to admins and editors who kept the category on. Billing goes to admins. Teammate emails go to the new member.

---

## 6. What needs adding before it can be built

| Need | Why | Change |
|---|---|---|
| Categories `milestones`, `monthly`, `updates` | So each can be turned off on its own | Columns in `notification_prefs`, kinds in `notify.ts`, rows in Settings, then Notifications |
| Skill-use log | "Zippie has skills" can't tell whether a skill was used | Record `use_skill` calls with the skill name |
| First-time-named per prompt | For "An AI named you for the first time" | A query over `daily_metrics`, or a small table of first wins |
| Click tracking | To know which email led to which feature | UTM tags on buttons, read in PostHog |
| Holdout group | To prove the emails help | 10% of new workspaces skip the section 3.3 flow for 8 weeks; compare feature use and paid conversion |

---

## 7. How we'll know it works

| Measure | Target to start with |
|---|---|
| Features used per paying workspace by week 8 | Up from today's baseline (measure it first) |
| Trial to paid | Up against the holdout |
| Each email's feature used within 7 days of the send | Tracked per email. An email that moves nobody gets rewritten or cut |
| Unsubscribes per send | Under 0.5%. Above that, slow the pace before adding more |
| Spam complaints | Under 0.1% (Resend's dashboard) |

---

## 8. Build order

| Phase | What ships | Why first |
|---|---|---|
| 1, **built** | The two fixes in section 1, the trial reorder (3.1), Meet Zippie, Your first draft, "Still in your trial" in the 3-days-left email, `/home?ask=` for Zippie, the `relay` and `laptop` scenes, and the trial's Research email. The four paying Research emails are written (`researchToolEmail`) and wait for the phase 2 picker, which knows each workspace's toolset | The trial decides who pays, and it's short |
| 2, **built** | The paying run (3.3) with the new picker and the skill-use log | The biggest gap: paying customers hear almost nothing |
| 3, **built** | Card failed and Before you go (3.7) | Revenue at risk, and only a few emails |
| 4, **built** | Milestones (3.4) and the monthly recap (3.5) | They need the new categories and some data work |
| 5, **built** | Growing (3.6), teammates (3.8) and What's new (3.9) | Useful once the rest has shown its numbers |

Still to wire up:

- **Your page is working** (3.4) is written and previewed, but it needs clicks for each page from Search Console, which Arrowsterr doesn't store yet.
- **What's new** sends nothing until someone adds a shipped feature to `WHATS_NEW`.
- The monthly recap hides its tasks row until tasks are counted for the month.
- Click tracking and the holdout group (section 6) aren't built.

---

## 9. Cost

| Item | Beta (50 teams) | Growth (500 teams) |
|---|---|---|
| Extra emails: about 10 to 15 a workspace in the first 8 weeks, then a recap and a few milestones a month. Roughly 1,000 and 10,000 a month, inside Resend Pro (check the plan's monthly limit) | $0 (check) | $0 (check) |
| Scene GIFs in `public/emails/` (about 11.5 MB in all), static files served by the app | $0 | $0 |
| Claude tokens (no AI writes any email) | $0 | $0 |
| **Added to the monthly bill** | **$0** | **$0** |

---

## 10. Questions to settle

1. Should paying customers get the section 3.3 run under `tips`, or under a new category such as "Product tips", so a customer can keep alerts and drop education?
2. Is a `cancel_at` email welcome, or would you rather a person writes those by hand?
3. Do we want a holdout from day one? It slows the proof that the emails work, but it's the only honest test.
4. Should agencies (several brands, white-label) get their own run, with client reports first?
