# Emails

Every email Arrowsterr sends, how it looks and how to set up the sign-in emails.

## The look

All emails share one kit, `src/lib/emailKit.ts`, in the v8 calm look from `docs/brand.md`:

- The logo PNG at 28px (`public/brand/arrowsterr-logo-color.png`, and the white version in dark mode). Gmail blocks SVG, so emails use PNG.
- A #F5F5F5 shell, one white panel with 12px corners and a #EBEBEB ring, Inter, a dark pill button.
- Signal Blue only for your own brand in bars. Green and red 6px tags for changes.
- A hidden preview line, so the inbox shows the point of the email.
- A dark-mode stylesheet for the clients that read one (Apple Mail, iOS Mail, Outlook for Mac).
- A plain-text copy of every email, built from the same blocks.
- A footer that says why the person got it, with Unsubscribe and Choose your emails where they apply.

What each email says lives in `src/lib/emails.ts` (pure builders) and `src/lib/reportEmail.ts`. The senders load the data:

| Email | Sender | Goes to |
|---|---|---|
| Weekly summary | `notify.ts` `sendWeekly` | Members who kept it on, Mondays from 8am |
| Visibility alert | `notify.ts` `emailAlert`, from `integrations.ts` | Members who kept it on |
| Brief ready or failed | `worker/handlers.ts` `brief` | The person who started it |
| Content Plan ready or failed | `worker/handlers.ts` `plan` | The person who started it |
| Trial ending, tasks at 80% | `nudges.ts` | Admins |
| Getting started (11 emails, below) | `nurture.ts`, run from `nudges.ts` | The person who made the workspace, if they kept tips on |
| Playbook lessons (8 emails, below). Off for now | `playbook.ts`, run from `nudges.ts` | Every member who kept playbook lessons on |
| Scheduled report | `scheduleServer.ts` | The schedule's list |
| Free tools paused | `freeTools.ts` | `FREE_ALERT_EMAIL` |
| Creator payouts, once a month | `creators.ts` | `CREATOR_PAYOUTS_EMAIL`, or `FREE_ALERT_EMAIL` |
| After the trial, the paying run, growing (below) | `nurture.ts` `pickJourney` | The person who made the workspace, if they kept tips on |
| Milestones, monthly recap, what's new, teammates | `emailJourney.ts`, run from `nudges.ts` | Members who kept that category on |
| Card failed, before you go, welcome back | `billingEmails.ts`, from the Stripe webhook | Admins |
| New device, security notice, inbox | `emails.ts`, from their senders | The person it's about |
| Confirm, sign-in link, reset password | The sign-in service | The person signing in |

Failed jobs never show a vendor or database error. `plainError` turns it into one plain line; the raw error stays in the logs.

## Getting started

New workspaces get a short run of emails in their first weeks. Each one asks for one thing and is skipped once that thing is done. Which one goes out when is in `src/lib/nurturePlan.ts` (pure, tested in `tests/nurture.test.ts`); `src/lib/nurture.ts` loads the data and sends.

The trial is 7 days, so these are tried in order and the first one that's due and not done goes out. The full plan for every flow, built in phases, is `docs/email-flows-plan.md`.

| Day | Email | Sends when |
|---|---|---|
| 0 | Welcome, with a first-week checklist | 15 minutes after the workspace is made |
| 1 | Two minutes to your first score | Still no brand |
| 2 | Here's who AI recommends instead of you | The first answers are in. Shows the real competitors and one answer that skipped the brand |
| 2 to 5 | Meet Zippie | On the trial, answers are in and nobody has chatted with Zippie (`ask_threads`). The button opens `/home?ask=` with a question about the top competitor typed in |
| 2 to 6 | The questions your buyers ask AI | Fewer than 10 prompts. Suggests prompts from the brand's topics, buyers and competitors |
| 3 | Turn your AI gaps into a content plan | On the trial with no Content Plan yet (`keyword_runs`). Opens Calendar, where Build makes the plan |
| 3+ | See what your competitors rank for | On the trial, a brand exists and nobody has run a keyword, domain, backlink or keyword gap lookup (`cost_ledger`). Lists the brand's competitor websites, each linking to its report at `/research/domains?q=`, then Keyword research, Backlinks and Keyword gap |
| 3+ | Write your first draft | On the trial, a Content Plan exists and no draft yet (`writer_drafts`). Names the plan's top piece and suggests Tone of voice when it isn't set |
| 4 | 3 days left on your trial | The trial email (`nudges.ts`). The workspace goes read-only until a plan is picked, and "Still in your trial" lists Zippie, the Content Plan, Research or a draft when nobody has tried them |
| 7+ | Your trial ended. Your data is safe. | The trial ended in the last 3 days. Compares Trial, Starter and Pro |
| 14 | See every AI, every day | On Free and seen in the last 7 days. Free is no longer sold, so only older Free workspaces get it |
| 14 | Want a hand setting it up? | On Free and not seen in the last 7 days. Replies go to support |
| 21+ | Your AI visibility changed while you were away | Not seen for 21 days. At most once every 90 days |

Rules: one a day at most, never on a day the trial email went out, only 9:00 to 18:00 in the workspace's time zone (the welcome goes out right away), and paying workspaces only get the setup emails (welcome, no brand, first look and prompts). Someone making a second workspace isn't new, so only their first gets these. Each send is logged in `email_log` as `nurture:<step>`.

Turn on:

1. Run `supabase/099_nurture.sql` (adds the Getting-started tips switch to Settings, then Notifications).
2. Optional settings: `NURTURE_SIGN_NAME` and `NURTURE_SIGN_ROLE` sign the welcome, no-brand and help emails and send them from that person's name. `NURTURE_REPLY_TO` sets where replies go (default support@arrowsterr.com). `NURTURE_START` sets the first workspace date that gets them (default 2026-11-19), so older workspaces never do. `NURTURE_OFF=1` stops them.

Each one opens with a Signal Blue hero (`hero` in `renderEmail`): an animated scene, a kicker, the title in white and one big visual (a number, a you-vs-them face-off, a progress bar, dots, a before and after, or the sender's initials). Below it: a few warm lines that say why the step helps, one short list, a button and a friendly last line. The kit's blocks for them: `steps` (a checklist with a hint under each step), `answer` (one AI answer as a chat), `compare` (plans side by side), `engines` (each AI as a chip in its own color) and `sign` (a sign-off). Every email Arrowsterr sends now has a hero with Zippie and motion: summaries, alerts, briefs, Content Plans, failed jobs, sign-in and security emails, reports and the journey emails below. The one exception is a white-label report (a Brand Kit with another maker's name), which keeps the calm look so an agency's clients never see Arrowsterr. `tests/emails.test.ts` checks that every email has a scene.

The copy follows the warm voice in `CLAUDE.md`: it speaks to "you", gives each tip a reason and ends with one next step. Every chunk of text is one or two lines on a phone (110 characters at most), so the email reads at a glance: split a longer thought into two short paragraphs, or cut it. `tests/emails.test.ts` checks this for every email with a hero.

Every email sent to one person opens with "Hi Sam," using the first name from their profile, or from signing up (Google gives one). When there's no name, or it looks like an email address or a handle, it says "Hi there," instead (`firstName()` in `emailKit.ts`, names loaded by `namesOf()` in `notify.ts`). The welcome subject uses the name too. Getting-started, trial, usage and Research emails end with "Talk soon," and who it's from: the person in `NURTURE_SIGN_NAME` when it's set, otherwise "Zippie and the Arrowsterr team". Weekly summaries, alerts, briefs and Content Plans open with one friendly line before the numbers.

Prose keeps its last two words together with a non-breaking space (`keep()` in `emailKit.ts`), so no single word ends up alone on the last line. Text of three words or fewer is left as it is.

### Scenes and motion

Each hero scene is a looping GIF in `public/emails/`, served from the app at `/emails/<scene>.gif`. It shows one line figure from [Hairline](https://github.com/lucasmarkes/hairline) (MIT, © 2026 Lucas Marques) in Signal Blue, with Zippie beside it. The emails link to these files, so scenes show up once an app that includes them is deployed.

| Scene | Hairline figure | Zippie | Email |
|---|---|---|---|
| `welcome` | `settle`: tiles slide into a tree | Happy | Welcome |
| `plug` | `plug`: a plug lifts toward its socket | Idle | Welcome without a brand, no brand yet |
| `dish` | `dish`: a dish turns to listen | Idle | First look |
| `query` | `query`: a question mark turns | Thinking | Prompt ideas |
| `format` | `format`: crooked lines snap square | Happy | Content Plan |
| `slow` | `slow`: a belt slows down | Idle | 3 days left on your trial |
| `vault` | `vault`: a vault dial turns | Idle | Trial ended, your data is safe |
| `router` | `router`: antennas turn | Happy | You're seeing 2 of 6 AIs |
| `keyboard` | `keyboard`: keys press down | Idle | Want a hand setting up? |
| `terrain` | `terrain`: pillars rise and fall | Idle | While you were away |
| `cabinet` | `cabinet`: blades slide out | Thinking | Tasks at 80% |
| `relay` | `relay`: paths light up tile by tile | Happy | Meet Zippie |
| `laptop` | `laptop`: the lid opens | Idle | Write your first draft |
| `loupe` | `loupe`: a lens sweeps over a page | Thinking | See what your competitors rank for, and Website research |
| `plot` | `plot`: bars rise on a chart | Happy | Keyword research |
| `branches` | `branches`: paths branch out from a row of points | Idle | Backlinks |
| `sieve` | `sieve`: stacked trays slide apart and back | Thinking | Keyword gap |
| `stack` | `stack` | Idle | Weekly summary, More brands |
| `phosphor` | `phosphor`: a grid of lights blinks on | Idle | Visibility alert |
| `patch` | `patch` | Thinking | Brief or Content Plan failed, card failed |
| `riffle` | `riffle`: pages riffle | Idle | Brief ready, scheduled report, report schedules, white label |
| `phone` | `phone` | Idle | New device, chat alerts |
| `padlock` | `padlock` | Idle | Reset password, email change, reauthenticate, security notice |
| `lockers` | `lockers` | Idle | Invite, add your team, teammate welcome |
| `drawer` | `drawer` | Idle | Inbox, teammate day 3 (editors) |
| `basket` | `basket` | Happy | Shopping |
| `rail` | `rail` | Happy | Publish to your site, first piece live |
| `elevator` | `elevator` | Happy | Autopilot, best week |
| `rebuild` | `rebuild` | Happy | Skills, welcome back |
| `terminal` | `terminal` | Thinking | MCP |
| `turntable` | `turntable` | Happy | Monthly recap |
| `exploded` | `exploded` | Happy | What's new |

To change a scene, edit `SCENES` in `scripts/email-art.mjs` (and in `src/lib/emailKit.ts` for a new name), then run:

```bash
npm run email-art
```

It draws Zippie from `src/components/Zippie.tsx` and his motion from `globals.css`, plays the figure in Chromium on a paused clock, and records one lap of its loop at 10 frames a second, 1.5x size. Each GIF loops without a jump and weighs 220 to 450 KB. It needs Playwright's Chromium and ffmpeg, and it uses gifsicle to shrink the files when it's installed. Outlook for Windows shows the first frame, so each scene still reads as a picture there.

On top of the GIFs, getting-started emails carry a little CSS motion for the apps that play it (Apple Mail and iOS Mail): the hero rises in, bars grow, checks and AI chips pop, list rows arrive one after another and the button glows softly while its arrow nudges. It sits inside `prefers-reduced-motion: no-preference`, and every element starts where it ends, so Gmail, Outlook and anyone who turned motion off see the finished email.

## After the trial and the paying run

When no getting-started step is due, `nurture.ts` asks `pickJourney` (pure, in `nurturePlan.ts`, tested in `tests/journey.test.ts`). The same rules apply: one a day at most, 9:00 to 18:00 local time, and only for people who kept tips on. The builders are in `src/lib/journeyEmails.ts`.

- **After the trial:** "Your data is still here" 14 days after it ended, and one last look at 30 days. Then nothing.
- **Paying, first 10 weeks:** one feature a week, in the order features build on: competitors, Content Plan, sources, Tone of voice, Website research, first draft, Search Console, Keyword research, publishing, report schedules, Skills, Keyword gap, Autopilot, chat alerts (Pro and up), Backlinks, Shopping, MCP, then your team. Each one is skipped when it's done or isn't in the plan's toolset.
- **Growing:** prompts full, more brands, white label and the alerts API, only when the need is real and at most one every 14 days.
- **Quiet for 21 days on a paying plan:** the win-back, at most once every 90 days.

## Milestones, recap, what's new and teammates

`src/lib/emailJourney.ts` runs from `nudges.ts`, in each workspace's 9:00 to 18:00:

- **Milestones** (category `milestones`): an AI names the brand for the first time on a question (once a month a brand), the brand passes a competitor (once for each competitor), the best week so far (once a month), and the first piece goes live (once). The checks are pure, in `src/lib/milestones.ts`.
- **Monthly recap** (category `monthly`): the first weekday of the month, paying plans only.
- **What's new** (category `updates`): entries in `src/lib/whatsNew.ts`, at most once every 28 days. The list is empty until a real feature ships.
- **Teammates:** a welcome in someone's first 3 days after they accept an invite, and one tip on day 3 to 6, under `tips`.

## Billing emails

`src/lib/billingEmails.ts` runs from the Stripe webhook and emails admins: card failed (once an invoice, with the amount and the retry date), before you go (when a cancel date is set) and welcome back (a read-only workspace that pays again). Turn off Stripe's own failed-payment emails, so nobody gets two.

Turn on: run `supabase/112_email_journey.sql`. It adds the Milestones, Monthly recap and What's new switches to Settings, then Notifications, and the `skill_uses` table that tells the paying run whether a skill was used.

## Playbook

**These are off.** Nothing sends, and Settings doesn't show them, until `PLAYBOOK_ON` in `src/lib/playbookPlan.ts` is `true`.

Once they're on, every workspace gets two short lessons a week after its first week. Each one teaches one idea and ends with a question for Zippie. The **Ask Zippie** button opens `/home?brand=ID&ask=QUESTION` with the question typed in, and the person sends it themselves. That way a link never uses anyone's tasks on its own.

Which lesson goes out when is in `src/lib/playbookPlan.ts` (pure, tested in `tests/playbook.test.ts`). The words are `playbookEmail` in `src/lib/emails.ts`. `src/lib/playbook.ts` loads the data and sends.

| # | Lesson | Subject | The question asks for |
|---|---|---|---|
| 1 | buyers | What buyers ask AI before they know [brand] | Weak prompts, and 10 better ones |
| 2 | competitors | Find the AI answers that skip [brand] | The top 5 competitors, and the prompts where they show up alone |
| 3 | sources | Where AI gets its facts about [brand] | The most cited sources, and a pitch for the ones that leave the brand out |
| 4 | crawlers | Can AI read [site]? | AI crawler visits and robots.txt blocks. Skipped without a website |
| 5 | engines | ChatGPT may know [brand]. Does Perplexity? | The AI that names the brand least, and its sources |
| 6 | facts | Does AI have its facts right about [brand]? | Missing or wrong brand facts, and the page to update |
| 7 | pages | How to write a page AI wants to quote | 5 prompts where competitors win, and a page for each |
| 8 | monday | A 5-minute check for Monday mornings | Prompts won and lost this week |

Lessons use the brand's own name, website, first topic and first competitor from its profile, and read fine without them.

Rules: Tuesday and Thursday, 9:00 to 18:00 in the workspace's time zone, once the workspace is 7 days old and its first brand has AI answers. A lesson never goes out within 20 hours of any other email in `email_log`, and a getting-started or feature email waits 20 hours after a lesson. Read-only workspaces and partner brands get none. Each send is logged in `email_log` as `playbook:<lesson>`.

Before you turn them on, keep two things in mind:

- Every workspace older than 7 days gets the first lesson on the next Tuesday or Thursday, so existing customers hear from you right away.
- Paying workspaces already get about one feature email a week from `nurture.ts`. With the lessons, that can reach three a week for their first months.

To turn them on, set `PLAYBOOK_ON` to `true`, update its test in `tests/playbook.test.ts` and deploy. The app has already run `supabase/117_playbook.sql`, which adds the choice people use to unsubscribe. `NURTURE_SIGN_NAME` and `NURTURE_SIGN_ROLE` sign the lessons too.

To add a lesson, add its id to `LESSONS` in `playbookPlan.ts` and its words to `lessonCopy` in `emails.ts`. Workspaces that finished the run get the new one next.

## Previews

```bash
npm run emails
```

This writes every email with sample data to `email-previews/` (HTML and plain text, ignored by git) and rewrites the three sign-in templates in `supabase/templates/`. Open a preview in a browser and switch the system to dark mode to see the dark version. Before a change to the look ships, send each email to Gmail, Outlook and Apple Mail.

## Sign-in emails

The sign-in service on the VPS asks the app to send every sign-in email (its Send Email hook, `src/app/api/auth/email-hook`), and the app designs it (`authEmail` in `src/lib/emails.ts`).

1. **Turn it on** with Claritia's setup script (`deploy/product-emails.sh` in the Claritia repo). It sets `GOTRUE_HOOK_SEND_EMAIL_*` on the sign-in service and the same `SEND_EMAIL_HOOK_SECRET` on the app.
2. **Keep the templates as a spare** for when the hook is off: `supabase/templates/confirmation.html`, `magic_link.html`, `recovery.html`, with their subjects in `subjects.txt`.
3. **Keep the code at 6 digits.** Email OTP length: 6. The sign-in screen takes the code under "We sent a link", so a link opened on another device still works.

Edit the builders in `src/lib/emails.ts` (`authEmail`), run `npm run emails` and paste the templates again. Never edit the HTML files by hand.

## Cost

| Item | Beta (50 teams) | Growth (500 teams) |
|---|---|---|
| Claritia, our own email service. Amazon delivers at $0.10 per 1,000 emails (check). | under $1 (check) | under $5 (check) |
| Logo PNGs and scene GIFs (4.5 MB in all), static files | $0 | $0 |
| Weekly detail (position, sentiment, prompts gained and lost) from saved runs, once a week per brand | $0 | $0 |
| Alert detail (each AI's move, prompts lost) from saved runs, only on alert days | $0 | $0 |
| Claude tokens (no AI in any email) | $0 | $0 |
| **Added to the monthly bill** | **$0** | **$0** |

Emails go through Claritia (`src/lib/claritia.ts`). A send people can turn off is `optional`, so a spam complaint about it never stops their sign-in codes. `/api/email/events` hears about emails that didn't arrive.

**Every email here can be edited in Claritia**, except scheduled reports and the "add this tag" note, which go out with a customer's own files or code. Each has a workflow in the Arrowsterr workspace, sorted into folders. The app still decides who gets which one and when, then calls the workflow with that person's details (`src/lib/claritiaFlow.ts`, and `flow` in `emails.ts`). While the workflow is a draft, or Claritia refuses the call, the app sends its own copy. While it's paused, nobody gets it, apart from sign-in and security emails: those always go out, as the app's own copy if need be. Change an email's words in Claritia once it's live there; a change in `emails.ts` only shows in the app's own copy.
